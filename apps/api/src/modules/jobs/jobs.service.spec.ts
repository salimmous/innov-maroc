import { ConfigService } from '@nestjs/config';
import { JobsService } from './jobs.module';
import { OutboxService } from './outbox.service';
import { CryptoService } from '../../common/crypto/crypto.service';

describe('JobsService & OutboxService Native Concurrency, Recovery & DLQ', () => {
  it('prevents duplicate execution under concurrent workers via atomic claim', async () => {
    const row: any = {
      id: 'job-concurrent-1',
      queueName: 'automations-delayed',
      jobName: 'delayed-workflow-step',
      payloadJson: { executionId: 'exec-1' },
      status: 'QUEUED',
      attemptsMade: 0,
      maxAttempts: 3,
      nextRunAt: new Date(),
    };

    const prismaMock: any = {
      backgroundJob: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...row })),
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const allowedStatuses: string[] = where.status?.in || [where.status];
          if (!allowedStatuses.includes(row.status)) {
            return { count: 0 };
          }
          Object.assign(row, data);
          return { count: 1 };
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(row, data);
          return { ...row };
        }),
      },
    };

    const workerA = new JobsService(new ConfigService({}), prismaMock);
    const workerB = new JobsService(new ConfigService({}), prismaMock);

    let executions = 0;
    const handler = async () => {
      executions += 1;
      await new Promise((r) => setTimeout(r, 15));
    };
    workerA.registerHandler('automations-delayed', 'delayed-workflow-step', handler);
    workerB.registerHandler('automations-delayed', 'delayed-workflow-step', handler);

    await Promise.all([
      workerA.processSingleDbJob('job-concurrent-1'),
      workerB.processSingleDbJob('job-concurrent-1'),
    ]);

    expect(executions).toBe(1);
    expect(row.status).toBe('COMPLETED');
  });

  it('transitions missing job handlers cleanly through RETRY_SCHEDULED to DEAD_LETTER instead of marking COMPLETED', async () => {
    const row: any = {
      id: 'job-missing-1',
      queueName: 'unknown-queue',
      jobName: 'missing-handler',
      payloadJson: {},
      status: 'QUEUED',
      attemptsMade: 0,
      maxAttempts: 2,
      nextRunAt: new Date(),
    };

    const prismaMock: any = {
      backgroundJob: {
        findUnique: jest.fn().mockImplementation(async () => ({ ...row })),
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          if (!(where.status?.in || []).includes(row.status)) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        }),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(row, data);
          return { ...row };
        }),
      },
    };

    const jobs = new JobsService(new ConfigService({}), prismaMock);
    await jobs.processSingleDbJob('job-missing-1');
    expect(row.status).toBe('RETRY_SCHEDULED');
    expect(row.lastError).toContain('No job handler registered');

    await jobs.processSingleDbJob('job-missing-1');
    expect(row.status).toBe('DEAD_LETTER');
  });

  it('recovers orphaned ACTIVE jobs during pollDueDatabaseJobs after worker restart', async () => {
    const orphanedRow: any = {
      id: 'job-orphan-1',
      queueName: 'recovery-q',
      jobName: 'recover-step',
      payloadJson: { ok: true },
      status: 'ACTIVE',
      attemptsMade: 1,
      maxAttempts: 3,
      updatedAt: new Date(Date.now() - 10 * 60_000),
      nextRunAt: new Date(Date.now() - 10 * 60_000),
    };

    const prismaMock: any = {
      backgroundJob: {
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          if (where.status === 'ACTIVE' && orphanedRow.status === 'ACTIVE') {
            Object.assign(orphanedRow, data);
            return { count: 1 };
          }
          if (Array.isArray(where.status?.in) && where.status.in.includes(orphanedRow.status)) {
            Object.assign(orphanedRow, data);
            return { count: 1 };
          }
          return { count: 0 };
        }),
        findMany: jest.fn().mockImplementation(async () =>
          ['QUEUED', 'RETRY_SCHEDULED'].includes(orphanedRow.status) ? [{ ...orphanedRow }] : [],
        ),
        findUnique: jest.fn().mockImplementation(async () => ({ ...orphanedRow })),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(orphanedRow, data);
          return { ...orphanedRow };
        }),
      },
    };

    const restartedJobs = new JobsService(new ConfigService({}), prismaMock);
    let ranRecovered = false;
    restartedJobs.registerHandler('recovery-q', 'recover-step', async () => {
      ranRecovered = true;
    });

    await restartedJobs.pollDueDatabaseJobs();
    expect(ranRecovered).toBe(true);
    expect(orphanedRow.status).toBe('COMPLETED');
  });

  it('dispatches Outbox events natively in-process without external URLs and recovers stale PROCESSING locks', async () => {
    const ev: any = {
      id: 'outbox-native-1',
      aggregateType: 'Lead',
      aggregateId: 'lead-1',
      eventType: 'LEAD_CREATED',
      idempotencyKey: 'lead-created:1',
      destination: 'NATIVE_AUTOMATION',
      payloadJson: { source: 'WEBSITE', email: 'client@casa.ma' },
      status: 'PROCESSING',
      retryCount: 0,
      maxRetries: 3,
      nextAttemptAt: new Date(Date.now() - 1000),
      updatedAt: new Date(Date.now() - 10 * 60_000),
      createdAt: new Date(),
    };

    const prismaMock: any = {
      outboxEvent: {
        updateMany: jest.fn().mockImplementation(async ({ where, data }: any) => {
          if (where.status === 'PROCESSING' && ev.status === 'PROCESSING') {
            Object.assign(ev, data);
            return { count: 1 };
          }
          if (Array.isArray(where.status?.in) && where.status.in.includes(ev.status)) {
            Object.assign(ev, data);
            return { count: 1 };
          }
          return { count: 0 };
        }),
        findMany: jest.fn().mockImplementation(async () =>
          ['PENDING', 'FAILED'].includes(ev.status) ? [{ ...ev }] : [],
        ),
        update: jest.fn().mockImplementation(async ({ data }: any) => {
          Object.assign(ev, data);
          return { ...ev };
        }),
      },
    };

    const config = new ConfigService({});
    const outbox = new OutboxService(prismaMock, config, new CryptoService(config));
    const received: string[] = [];
    outbox.registerSubscriber('LEAD_CREATED', async (event) => {
      received.push(event.idempotencyKey);
    });

    const summary = await outbox.dispatchPending(10);
    expect(summary.delivered).toBe(1);
    expect(received).toEqual(['lead-created:1']);
    expect(ev.status).toBe('DELIVERED');
  });
});
