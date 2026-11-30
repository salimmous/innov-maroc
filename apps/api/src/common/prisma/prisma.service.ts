import { Global, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to PostgreSQL database');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async nextSequenceNumber(
    counterKey: string,
    seedFloor = 0,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const client = tx || this;
    const rows = await client.$queryRaw<Array<{ current_value: number }>>`
      INSERT INTO "document_counters" ("prefix", "current_value", "updated_at")
      VALUES (${counterKey}, ${Math.max(1, seedFloor + 1)}, NOW())
      ON CONFLICT ("prefix") DO UPDATE
      SET "current_value" = GREATEST("document_counters"."current_value", ${Math.max(0, seedFloor)}) + 1,
          "updated_at" = NOW()
      RETURNING "current_value"
    `;
    return Number(rows[0]?.current_value ?? seedFloor + 1);
  }

  async nextDocumentReference(
    prefix: string,
    seedCountFn?: () => Promise<number>,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const year = new Date().getFullYear();
    const key = `${prefix}-${year}`;
    const floor = seedCountFn ? await seedCountFn() : 0;
    const seq = await this.nextSequenceNumber(key, floor, tx);
    return `${key}-${String(seq).padStart(5, '0')}`;
  }
}

@Global()
@Injectable()
export class PrismaModule {}
