import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface OutboxRow {
  id: string;
  type: string;
  payload: Prisma.JsonValue;
}

@Injectable()
export class OutboxRepository {
  constructor(private readonly prisma: PrismaService) {}

  async insert(
    type: string,
    payload: Prisma.InputJsonObject,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await tx.outbox.create({ data: { id: uuidv7(), type, payload } });
  }

  /**
   * Hands pending rows to `dispatch` and marks them sent, in one transaction: if dispatching
   * fails, they stay pending. SKIP LOCKED lets several workers run this at once (ADR-0017).
   */
  dispatchPending(limit: number, dispatch: (rows: OutboxRow[]) => Promise<void>): Promise<number> {
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<OutboxRow[]>`
          SELECT id, type, payload
          FROM outbox
          WHERE dispatched_at IS NULL
          ORDER BY created_at
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED`;
        if (rows.length === 0) return 0;
        await dispatch(rows);
        await tx.outbox.updateMany({
          where: { id: { in: rows.map((row) => row.id) } },
          data: { dispatchedAt: new Date() },
        });
        return rows.length;
      },
      { timeout: 10_000 },
    );
  }

  async deleteDispatchedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.outbox.deleteMany({
      where: { dispatchedAt: { lt: cutoff } },
    });
    return count;
  }
}
