import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { OutboxRepository } from './outbox.repository.js';
import type { OutboxPayloads, OutboxType } from './outbox.types.js';

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class OutboxService {
  constructor(private readonly outbox: OutboxRepository) {}

  /** Records a side effect. Pass the transaction of the business change it belongs to. */
  add<T extends OutboxType>(
    type: T,
    payload: OutboxPayloads[T],
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    return this.outbox.insert(type, payload, tx);
  }

  /** Housekeeping: removes rows a week after they were dispatched (docs/database.md §9). */
  deleteOld(now = Date.now()): Promise<number> {
    return this.outbox.deleteDispatchedBefore(new Date(now - RETENTION_MS));
  }
}
