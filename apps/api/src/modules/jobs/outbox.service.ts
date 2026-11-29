import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CryptoService } from '../../common/crypto/crypto.service';

@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly crypto: CryptoService,
  ) {}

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

    const event = await db.outboxEvent.create({
      data: {
        aggregateType: opts.aggregateType,
        aggregateId: opts.aggregateId,
        eventType: opts.eventType,
        idempotencyKey: opts.idempotencyKey,
        destination: opts.destination || 'N8N_AUTOMATION',
        payloadJson: opts.payload as any,
        status: 'PENDING',
        maxRetries: opts.maxRetries ?? 5,
      },
    });
    return { deduplicated: false, event };
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async scheduledDispatch() {
    const baseUrl = this.config.get<string>('N8N_WEBHOOK_BASE_URL')?.trim();
    if (!baseUrl) return;
    await this.dispatchPending(20);
  }

  async dispatchPending(limit = 20) {
    const baseUrl = this.config.get<string>('N8N_WEBHOOK_BASE_URL')?.trim();
    const secret = this.config.get<string>('N8N_WEBHOOK_SECRET')?.trim() || '';

    const due = await this.prisma.outboxEvent.findMany({
      where: {
        status: { in: ['PENDING', 'FAILED'] },
        nextAttemptAt: { lte: new Date() },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });

    const summary = {
      checked: due.length,
      delivered: 0,
      retrying: 0,
      deadLettered: 0,
      deferredUnconfigured: 0,
    };

    for (const ev of due) {
      if (!baseUrl) {
        await this.prisma.outboxEvent.update({
          where: { id: ev.id },
          data: {
            lastError:
              'N8N_WEBHOOK_BASE_URL is not configured; event retained durably in PENDING outbox',
          },
        });
        summary.deferredUnconfigured += 1;
        continue;
      }

      const attempt = ev.retryCount + 1;
      await this.prisma.outboxEvent.update({
        where: { id: ev.id },
        data: { status: 'PROCESSING', retryCount: attempt },
      });

      const targetUrl = `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(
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

      try {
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
      configuredDestination: Boolean(
        this.config.get<string>('N8N_WEBHOOK_BASE_URL')?.trim(),
      ),
      counts: counts.reduce(
        (acc, row) => ({ ...acc, [row.status]: row._count._all }),
        {} as Record<string, number>,
      ),
      events,
    };
  }
}
