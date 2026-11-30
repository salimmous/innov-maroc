import {
  Global,
  Injectable,
  Logger,
  Module,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OutboxService } from './outbox.service';

export { OutboxService };

export type JobHandler = (payload: Record<string, unknown>) => Promise<void>;

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly handlers = new Map<string, JobHandler>();
  private readonly bullQueues = new Map<string, Queue>();
  private readonly bullWorkers = new Map<string, Worker>();
  private readonly workerConnections: IORedis[] = [];
  private redisConnection: IORedis | null = null;
  private bullActive = false;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    const redisEnabled = this.config.get<string>('REDIS_ENABLED') === 'true';
    const redisUrl = this.config.get<string>('REDIS_URL');
    if (redisEnabled && redisUrl) {
      try {
        const conn = new IORedis(redisUrl, {
          maxRetriesPerRequest: null,
          connectTimeout: 2000,
          lazyConnect: true,
        });
        await conn.connect();
        await conn.ping();
        this.redisConnection = conn;
        this.bullActive = true;
        // Bind workers for handlers registered before Redis initialization finished
        for (const key of this.handlers.keys()) {
          const [queueName] = key.split(':');
          if (queueName) {
            this.ensureBullQueueAndWorker(queueName);
          }
        }
        this.logger.log('Connected to Redis for BullMQ background processing');
      } catch (err) {
        this.logger.warn(
          `Redis unreachable (${(err as Error).message}); activating PostgreSQL durable queue processor with DLQ`,
        );
        this.bullActive = false;
      }
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const worker of this.bullWorkers.values()) {
      await worker.close();
    }
    for (const queue of this.bullQueues.values()) {
      await queue.close();
    }
    for (const wConn of this.workerConnections) {
      await wConn.quit().catch(() => undefined);
    }
    if (this.redisConnection) {
      await this.redisConnection.quit().catch(() => undefined);
    }
  }

  private ensureBullQueueAndWorker(queueName: string): Queue | null {
    if (!this.bullActive || !this.redisConnection) {
      return null;
    }

    let queue = this.bullQueues.get(queueName);
    if (!queue) {
      queue = new Queue(queueName, { connection: this.redisConnection as any });
      this.bullQueues.set(queueName, queue);
    }

    if (!this.bullWorkers.has(queueName)) {
      // BullMQ Workers issue blocking commands and require their own dedicated IORedis connection
      const workerConn = this.redisConnection.duplicate({ maxRetriesPerRequest: null });
      this.workerConnections.push(workerConn);

      const worker = new Worker(
        queueName,
        async (job) => {
          const jobRef = String(job.id || '');
          const attempt = (job.attemptsMade || 0) + 1;
          const maxAttempts = job.opts?.attempts ?? 3;
          const fn = this.handlers.get(`${queueName}:${job.name}`);

          await this.prisma.backgroundJob.updateMany({
            where: { OR: [{ id: jobRef }, { idempotencyKey: jobRef }] },
            data: { status: 'ACTIVE', attemptsMade: attempt },
          });

          try {
            if (!fn) {
              throw new Error(`No job handler registered for ${queueName}:${job.name}`);
            }
            await fn((job.data as Record<string, unknown>) || {});
            await this.prisma.backgroundJob.updateMany({
              where: { OR: [{ id: jobRef }, { idempotencyKey: jobRef }] },
              data: { status: 'COMPLETED', completedAt: new Date(), lastError: null },
            });
          } catch (err) {
            const errorMsg = (err as Error).message || 'BullMQ job execution error';
            const isDeadLetter = attempt >= maxAttempts;
            await this.prisma.backgroundJob.updateMany({
              where: { OR: [{ id: jobRef }, { idempotencyKey: jobRef }] },
              data: {
                status: isDeadLetter ? 'DEAD_LETTER' : 'RETRY_SCHEDULED',
                lastError: errorMsg,
              },
            });
            throw err;
          }
        },
        { connection: workerConn as any },
      );
      this.bullWorkers.set(queueName, worker);
    }

    return queue;
  }

  registerHandler(queueName: string, jobName: string, handler: JobHandler): void {
    this.handlers.set(`${queueName}:${jobName}`, handler);
    this.ensureBullQueueAndWorker(queueName);
  }

  async enqueue(opts: {
    queueName: string;
    jobName: string;
    payload: Record<string, unknown>;
    idempotencyKey?: string;
    maxAttempts?: number;
    delayMs?: number;
  }) {
    const maxAttempts = opts.maxAttempts ?? 3;
    const nextRunAt = new Date(Date.now() + (opts.delayMs ?? 0));

    if (opts.idempotencyKey) {
      const existing = await this.prisma.backgroundJob.findUnique({
        where: { idempotencyKey: opts.idempotencyKey },
      });
      if (existing) {
        return existing;
      }
    }

    const record = await this.prisma.backgroundJob.create({
      data: {
        queueName: opts.queueName,
        jobName: opts.jobName,
        idempotencyKey: opts.idempotencyKey ?? null,
        payloadJson: opts.payload as any,
        status: 'QUEUED',
        maxAttempts,
        nextRunAt,
      },
    });

    if (this.bullActive && this.redisConnection) {
      const queue =
        this.ensureBullQueueAndWorker(opts.queueName) ||
        new Queue(opts.queueName, { connection: this.redisConnection as any });
      this.bullQueues.set(opts.queueName, queue);
      await queue.add(opts.jobName, opts.payload, {
        jobId: opts.idempotencyKey || record.id,
        attempts: maxAttempts,
        backoff: { type: 'exponential', delay: 2000 },
        delay: opts.delayMs ?? 0,
      });
    } else if (!opts.delayMs) {
      await this.processSingleDbJob(record.id);
    }

    return record;
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async pollDueDatabaseJobs(): Promise<void> {
    if (this.bullActive) return;

    // Recover jobs stranded in ACTIVE after a worker crash >5 minutes ago
    const staleCutoff = new Date(Date.now() - 5 * 60 * 1000);
    await this.prisma.backgroundJob.updateMany({
      where: {
        status: 'ACTIVE',
        updatedAt: { lt: staleCutoff },
      },
      data: {
        status: 'RETRY_SCHEDULED',
        nextRunAt: new Date(),
        lastError: 'Recovered stale ACTIVE lock after worker interruption',
      },
    });

    const dueJobs = await this.prisma.backgroundJob.findMany({
      where: {
        status: { in: ['QUEUED', 'RETRY_SCHEDULED'] },
        nextRunAt: { lte: new Date() },
      },
      orderBy: { nextRunAt: 'asc' },
      take: 20,
    });

    for (const job of dueJobs) {
      await this.processSingleDbJob(job.id);
    }
  }

  async processSingleDbJob(jobId: string): Promise<void> {
    const job = await this.prisma.backgroundJob.findUnique({ where: { id: jobId } });
    if (!job || !['QUEUED', 'RETRY_SCHEDULED'].includes(job.status)) return;

    const handler = this.handlers.get(`${job.queueName}:${job.jobName}`);
    const attempt = job.attemptsMade + 1;

    // Atomic conditional claim prevents double-execution across workers/cron ticks
    const claimed = await this.prisma.backgroundJob.updateMany({
      where: { id: job.id, status: { in: ['QUEUED', 'RETRY_SCHEDULED'] } },
      data: { status: 'ACTIVE', attemptsMade: attempt },
    });
    if (claimed.count === 0) return;

    try {
      if (!handler) {
        throw new Error(`No job handler registered for ${job.queueName}:${job.jobName}`);
      }
      await handler((job.payloadJson as Record<string, unknown>) || {});

      await this.prisma.backgroundJob.update({
        where: { id: job.id },
        data: { status: 'COMPLETED', completedAt: new Date(), lastError: null },
      });
    } catch (err) {
      const errorMsg = (err as Error).message || 'Job execution error';
      if (attempt >= job.maxAttempts) {
        await this.prisma.backgroundJob.update({
          where: { id: job.id },
          data: { status: 'DEAD_LETTER', lastError: errorMsg },
        });
      } else {
        const backoffMs = Math.pow(2, attempt) * 2000;
        await this.prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: 'RETRY_SCHEDULED',
            lastError: errorMsg,
            nextRunAt: new Date(Date.now() + backoffMs),
          },
        });
      }
    }
  }

  async getQueueStats() {
    const grouped = await this.prisma.backgroundJob.groupBy({
      by: ['queueName', 'status'],
      _count: { _all: true },
    });
    const deadLetters = await this.prisma.backgroundJob.findMany({
      where: { status: 'DEAD_LETTER' },
      orderBy: { updatedAt: 'desc' },
      take: 25,
    });
    return {
      mode: this.bullActive ? 'BULLMQ_REDIS' : 'POSTGRES_DURABLE_FALLBACK',
      counts: grouped,
      deadLetters,
    };
  }
}

@Global()
@Module({
  providers: [JobsService, OutboxService],
  exports: [JobsService, OutboxService],
})
export class JobsModule { }
