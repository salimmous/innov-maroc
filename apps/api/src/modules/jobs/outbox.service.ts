import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';

export type OutboxSubscriber = (event: {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  idempotencyKey: string;
  destination: string;
  payload: Record<string, unknown>;
}) => Promise<void>;

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private readonly subscribers = new Map<string, OutboxSubscriber[]>();
  private isDispatching = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly crypto: CryptoService,
  ) {}

  registerSubscriber(eventType: string, handler: OutboxSubscriber): void {
    const existing = this.subscribers.get(eventType) || [];
    existing.push(handler);
    this.subscribers.set(eventType, existing);
  }

  private async runWithTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async dispatchNativeInProcess(ev: {
    id: string;
    aggregateType: string;
    aggregateId: string;
    eventType: string;
    idempotencyKey: string;
    destination: string;
    payloadJson: unknown;
  }) {
    const handlers = [
      ...(this.subscribers.get(ev.eventType) || []),
      ...(this.subscribers.get('*') || []),
    ];
    const payload =
      ev.payloadJson && typeof ev.payloadJson === 'object' && !Array.isArray(ev.payloadJson)
        ? (ev.payloadJson as Record<string, unknown>)
        : {};
    for (const handler of handlers) {
      await this.runWithTimeout(
        handler({
          id: ev.id,
          aggregateType: ev.aggregateType,
          aggregateId: ev.aggregateId,
          eventType: ev.eventType,
          idempotencyKey: ev.idempotencyKey,
          destination: ev.destination,
          payload,
        }),
        15_000,
        `Outbox subscriber (${ev.eventType})`,
      );
    }
  }

  private validateOutboundUrl(baseUrl: string): URL {
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new BadRequestException('Invalid OUTBOUND_WEBHOOK_BASE_URL');
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.startsWith('169.254.')
    ) {
      throw new BadRequestException('Blocked link-local/metadata host on OUTBOUND_WEBHOOK_BASE_URL');
    }
    if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
      throw new BadRequestException('OUTBOUND_WEBHOOK_BASE_URL must use https:// in production');
    }
    return parsed;
  }

  /**
   * Atomically enqueue an outbox event inside the caller's Prisma transaction
   * (or standalone when tx is omitted) with strict idempotency key deduplication.
   */
  async enqueue(
    opts: {
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      idempotencyKey: string;
      destination?: string;
      payload: Record<string, unknown>;
      maxRetries?: number;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx || this.prisma;
    const existing = await db.outboxEvent.findUnique({
      where: { idempotencyKey: opts.idempotencyKey },
    });
    if (existing) {
      return { deduplicated: true, event: existing };
    }

    try {
      const event = await db.outboxEvent.create({
        data: {
          aggregateType: opts.aggregateType,
          aggregateId: opts.aggregateId,
          eventType: opts.eventType,
          idempotencyKey: opts.idempotencyKey,
          destination: opts.destination || 'NATIVE_AUTOMATION',
          payloadJson: opts.payload as any,
          status: 'PENDING',
          maxRetries: opts.maxRetries ?? 5,
        },
      });
      return { deduplicated: false, event };
    } catch (err: any) {
      if (err?.code === 'P2002') {
        const raced = await db.outboxEvent.findUnique({
          where: { idempotencyKey: opts.idempotencyKey },
        });
        if (raced) {
          return { deduplicated: true, event: raced };
        }
      }
      throw err;
    }
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async scheduledDispatch() {
    if (this.isDispatching) return;
    this.isDispatching = true;
    try {
      await this.dispatchPending(20);
    } finally {
      this.isDispatching = false;
    }
  }

  async dispatchPending(limit = 20) {
    const baseUrl = this.config.get<string>('OUTBOUND_WEBHOOK_BASE_URL')?.trim();
    const secret =
      this.config.get<string>('OUTBOUND_WEBHOOK_SECRET')?.trim() ||
      this.config.get<string>('INBOUND_WEBHOOK_SECRET')?.trim() ||
      '';

    // Recover stale PROCESSING locks, moving poison pills at maxRetries directly to DEAD_LETTER
    const staleCutoff = new Date(Date.now() - 5 * 60 * 1000);
    const staleRows = await this.prisma.outboxEvent.findMany({
      where: {
        status: 'PROCESSING',
        updatedAt: { lt: staleCutoff },
      },
      take: 50,
    }).catch(() => [] as any[]);
    if (staleRows.length > 0) {
      for (const sRow of staleRows) {
        const exhausted = sRow.retryCount >= sRow.maxRetries;
        await this.prisma.outboxEvent.updateMany({
          where: { id: sRow.id, status: 'PROCESSING' },
          data: {
            status: exhausted ? 'DEAD_LETTER' : 'FAILED',
            nextAttemptAt: new Date(),
            lastError: exhausted
              ? 'Exhausted retries after stale PROCESSING lock recovery'
              : 'Recovered stale PROCESSING lock after worker interruption',
          },
        });
      }
    } else {
      await this.prisma.outboxEvent.updateMany({
        where: { status: 'PROCESSING', updatedAt: { lt: staleCutoff } },
        data: {
          status: 'FAILED',
          nextAttemptAt: new Date(),
          lastError: 'Recovered stale PROCESSING lock after worker interruption',
        },
      });
    }

    let due: any[] = [];
    if (typeof this.prisma.$queryRaw === 'function') {
      const now = new Date();
      const rows = baseUrl
        ? await this.prisma.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM "outbox_events"
            WHERE "status" IN ('PENDING', 'FAILED') AND "next_attempt_at" <= ${now}
            ORDER BY "created_at" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `
        : await this.prisma.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM "outbox_events"
            WHERE "status" IN ('PENDING', 'FAILED')
              AND "next_attempt_at" <= ${now}
              AND "destination" <> 'EXTERNAL_WEBHOOK'
            ORDER BY "created_at" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
          `;
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        due = await this.prisma.outboxEvent.findMany({
          where: { id: { in: ids } },
          orderBy: { createdAt: 'asc' },
        });
      }
    } else {
      due = await this.prisma.outboxEvent.findMany({
        where: {
          ...(baseUrl ? {} : { destination: { not: 'EXTERNAL_WEBHOOK' } }),
          status: { in: ['PENDING', 'FAILED'] },
          nextAttemptAt: { lte: new Date() },
        },
        orderBy: { createdAt: 'asc' },
        take: limit,
      });
    }

    const summary = {
      checked: due.length,
      delivered: 0,
      retrying: 0,
      deadLettered: 0,
      deferredUnconfigured: 0,
    };

    for (const ev of due) {
      const isExternalWebhook = ev.destination === 'EXTERNAL_WEBHOOK';
      if (isExternalWebhook && !baseUrl) {
        summary.deferredUnconfigured += 1;
        continue;
      }

      const attempt = ev.retryCount + 1;
      const claimed = await this.prisma.outboxEvent.updateMany({
        where: { id: ev.id, status: { in: ['PENDING', 'FAILED'] } },
        data: { status: 'PROCESSING', retryCount: attempt },
      });
      if (claimed.count === 0) {
        continue;
      }

      try {
        if (!isExternalWebhook) {
          await this.dispatchNativeInProcess(ev);
        } else {
          this.validateOutboundUrl(baseUrl!);
          if (process.env.NODE_ENV === 'production' && !secret) {
            throw new Error('OUTBOUND_WEBHOOK_SECRET is required in production');
          }
          const targetUrl = `${baseUrl!.replace(/\/$/, '')}/${encodeURIComponent(
            ev.eventType.toLowerCase(),
          )}`;
          const bodyStr = JSON.stringify({
            id: ev.id,
            idempotencyKey: ev.idempotencyKey,
            aggregateType: ev.aggregateType,
            aggregateId: ev.aggregateId,
            eventType: ev.eventType,
            occurredAt: ev.createdAt,
            payload: ev.payloadJson,
          });

          const signature = secret ? this.crypto.hmacSha256Hex(secret, bodyStr) : '';
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10000);
          try {
            const resp = await fetch(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Innov-Outbox-Id': ev.id,
                'X-Innov-Idempotency-Key': ev.idempotencyKey,
                ...(signature ? { 'X-Innov-Outbox-Signature': signature } : {}),
              },
              body: bodyStr,
              signal: controller.signal,
            });
            if (!resp.ok) {
              throw new Error(`Outbox destination returned HTTP ${resp.status}`);
            }
          } finally {
            clearTimeout(timer);
          }
        }

        await this.prisma.outboxEvent.update({
          where: { id: ev.id },
          data: {
            status: 'DELIVERED',
            deliveredAt: new Date(),
            lastError: null,
          },
        });
        summary.delivered += 1;
      } catch (err) {
        const msg = (err as Error).message || 'Outbox delivery failed';
        if (attempt >= ev.maxRetries) {
          await this.prisma.outboxEvent.update({
            where: { id: ev.id },
            data: { status: 'DEAD_LETTER', lastError: msg },
          });
          summary.deadLettered += 1;
        } else {
          const backoffMs = Math.pow(2, attempt) * 5000;
          await this.prisma.outboxEvent.update({
            where: { id: ev.id },
            data: {
              status: 'FAILED',
              lastError: msg,
              nextAttemptAt: new Date(Date.now() + backoffMs),
            },
          });
          summary.retrying += 1;
        }
        this.logger.warn(`Outbox event ${ev.id} attempt ${attempt} failed: ${msg}`);
      }
    }

    return summary;
  }

  async replayDeadLetter(id: string) {
    const ev = await this.prisma.outboxEvent.findUnique({ where: { id } });
    if (!ev) throw new NotFoundException('Outbox event not found');
    if (ev.status === 'PROCESSING') {
      throw new BadRequestException('Cannot replay an event currently PROCESSING');
    }
    return this.prisma.outboxEvent.update({
      where: { id },
      data: {
        status: 'PENDING',
        retryCount: 0,
        nextAttemptAt: new Date(),
        lastError: null,
      },
    });
  }

  async markDeadLetterForRecoveryTest(id: string, reason: string) {
    const ev = await this.prisma.outboxEvent.findUnique({ where: { id } });
    if (!ev) throw new NotFoundException('Outbox event not found');
    return this.prisma.outboxEvent.update({
      where: { id },
      data: { status: 'DEAD_LETTER', lastError: reason },
    });
  }

  async getOutboxOverview(status?: string) {
    const [counts, events] = await Promise.all([
      this.prisma.outboxEvent.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.outboxEvent.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    return {
      configuredDestination: true,
      externalWebhookConfigured: Boolean(
        this.config.get<string>('OUTBOUND_WEBHOOK_BASE_URL')?.trim(),
      ),
      counts: counts.reduce(
        (acc, row) => ({ ...acc, [row.status]: row._count._all }),
        {} as Record<string, number>,
      ),
      events,
    };
  }
}
