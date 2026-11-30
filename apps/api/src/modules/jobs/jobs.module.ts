import {
  BadRequestException,
  Global,
  Injectable,
  Logger,
  Module,
  NotFoundException,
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly handlers = new Map<string, JobHandler>();
  private readonly bullQueues = new Map<string, Queue>();
  private readonly bullWorkers = new Map<string, Worker>();
  private readonly workerConnections: IORedis[] = [];
  private redisConnection: IORedis | null = null;
  private bullActive = false;
  private isPollingJobs = false;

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
          const dataObj = (job.data as Record<string, unknown>) || {};
          const explicitBgId =
            typeof dataObj.__bgJobId === 'string' && UUID_REGEX.test(dataObj.__bgJobId)
              ? dataObj.__bgJobId
              : undefined;
          const whereClause = explicitBgId
            ? { id: explicitBgId }
            : UUID_REGEX.test(jobRef)
              ? { OR: [{ id: jobRef }, { idempotencyKey: jobRef }] }
              : { idempotencyKey: jobRef };

          const attempt = (job.attemptsMade || 0) + 1;
          const maxAttempts = job.opts?.attempts ?? 3;
          const fn = this.handlers.get(`${queueName}:${job.name}`);

          await this.prisma.backgroundJob.updateMany({
            where: whereClause,
            data: { status: 'ACTIVE', attemptsMade: attempt },
          });

          try {
            if (!fn) {
              throw new Error(`No job handler registered for ${queueName}:${job.name}`);
            }
            const cleanPayload = { ...dataObj };
            delete cleanPayload.__bgJobId;
            await fn(cleanPayload);
            await this.prisma.backgroundJob.updateMany({
              where: whereClause,
              data: { status: 'COMPLETED', completedAt: new Date(), lastError: null },
            });
          } catch (err) {
            const errorMsg = (err as Error).message || 'BullMQ job execution error';
            const isDeadLetter = attempt >= maxAttempts;
            await this.prisma.backgroundJob.updateMany({
              where: whereClause,
              data: {
                status: isDeadLetter ? 'DEAD_LETTER' : 'RETRY_SCHEDULED',
                lastError: errorMsg,
              },
            });
            throw err;
          }
        },
        { connection: workerConn as any, concurrency: 5 },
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

    let record: any;
    try {
      record = await this.prisma.backgroundJob.create({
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
    } catch (err: any) {
      if (err?.code === 'P2002' && opts.idempotencyKey) {
        const raced = await this.prisma.backgroundJob.findUnique({
          where: { idempotencyKey: opts.idempotencyKey },
        });
        if (raced) return raced;
      }
      throw err;
    }

    if (this.bullActive && this.redisConnection) {
      try {
        const queue =
          this.ensureBullQueueAndWorker(opts.queueName) ||
          new Queue(opts.queueName, { connection: this.redisConnection as any });
        this.bullQueues.set(opts.queueName, queue);
        await queue.add(
          opts.jobName,
          { ...opts.payload, __bgJobId: record.id },
          {
            jobId: record.id,
            attempts: maxAttempts,
            backoff: { type: 'exponential', delay: 2000 },
            delay: opts.delayMs ?? 0,
            removeOnComplete: { age: 3600, count: 500 },
            removeOnFail: { age: 7 * 24 * 3600, count: 500 },
          },
        );
      } catch (err) {
        await this.prisma.backgroundJob.update({
          where: { id: record.id },
          data: {
            status: 'RETRY_SCHEDULED',
            lastError: `BullMQ enqueue deferred: ${(err as Error).message}`,
            nextRunAt: new Date(Date.now() + 10_000),
          },
        });
      }
    } else if (!opts.delayMs) {
      await this.processSingleDbJob(record.id);
    }

    return record;
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async pollDueDatabaseJobs(): Promise<void> {
    if (this.isPollingJobs) return;
    this.isPollingJobs = true;
    try {
      const staleCutoff = new Date(Date.now() - 5 * 60 * 1000);
      if (typeof (this.prisma as any).$executeRaw === 'function') {
        await (this.prisma as any).$executeRaw`
          UPDATE "background_jobs"
          SET
            "status" = CASE WHEN "attempts_made" >= "max_attempts" THEN 'DEAD_LETTER' ELSE 'RETRY_SCHEDULED' END,
            "next_run_at" = NOW(),
            "last_error" = CASE
              WHEN "attempts_made" >= "max_attempts" THEN 'Exhausted maxAttempts after stale ACTIVE lock recovery'
              ELSE 'Recovered stale ACTIVE lock after worker interruption'
            END
          WHERE "status" = 'ACTIVE' AND "updated_at" < ${staleCutoff}
        `;
      } else {
        await this.prisma.backgroundJob.updateMany({
          where: { status: 'ACTIVE', updatedAt: { lt: staleCutoff } },
          data: {
            status: 'RETRY_SCHEDULED',
            nextRunAt: new Date(),
            lastError: 'Recovered stale ACTIVE lock after worker interruption',
          },
        });
      }

      if (this.bullActive) {
        // Only rescue orphaned QUEUED/RETRY_SCHEDULED DB jobs whose BullMQ add failed >60s ago
        const rescueCutoff = new Date(Date.now() - 60_000);
        const stranded = await this.prisma.backgroundJob.findMany({
          where: {
            status: 'RETRY_SCHEDULED',
            nextRunAt: { lte: new Date() },
            updatedAt: { lt: rescueCutoff },
          },
          take: 10,
        });
        for (const job of stranded) {
          await this.processSingleDbJob(job.id);
        }
        return;
      }

      let dueJobs: any[] = [];
      if (typeof this.prisma.$queryRaw === 'function') {
        const now = new Date();
        const lockedIds = await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "background_jobs"
          WHERE "status" IN ('QUEUED', 'RETRY_SCHEDULED') AND "next_run_at" <= ${now}
          ORDER BY "next_run_at" ASC
          LIMIT 20
          FOR UPDATE SKIP LOCKED
        `;
        if (lockedIds.length > 0) {
          dueJobs = await this.prisma.backgroundJob.findMany({
            where: { id: { in: lockedIds.map((r) => r.id) } },
            orderBy: { nextRunAt: 'asc' },
          });
        }
      } else {
        dueJobs = await this.prisma.backgroundJob.findMany({
          where: {
            status: { in: ['QUEUED', 'RETRY_SCHEDULED'] },
            nextRunAt: { lte: new Date() },
          },
          orderBy: { nextRunAt: 'asc' },
          take: 20,
        });
      }

      for (const job of dueJobs) {
        await this.processSingleDbJob(job.id);
      }
    } finally {
      this.isPollingJobs = false;
    }
  }

  async replayDeadLetterJob(id: string) {
    const job = await this.prisma.backgroundJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException('Background job not found');
    if (job.status === 'ACTIVE' || job.status === 'COMPLETED') {
      throw new BadRequestException(`Cannot replay background job in ${job.status} status`);
    }
    const reset = await this.prisma.backgroundJob.update({
      where: { id },
      data: {
        status: 'QUEUED',
        attemptsMade: 0,
        lastError: null,
        nextRunAt: new Date(),
      },
    });
    if (this.bullActive && this.redisConnection) {
      const queue = this.ensureBullQueueAndWorker(job.queueName);
      await queue?.add(
        job.jobName,
        { ...((job.payloadJson as Record<string, unknown>) || {}), __bgJobId: job.id },
        { jobId: job.id, attempts: job.maxAttempts },
      );
    } else {
      await this.processSingleDbJob(job.id);
    }
    return reset;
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
