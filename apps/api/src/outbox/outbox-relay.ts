import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { withTimeout } from '../common/with-timeout.js';
import { EMAIL_QUEUE } from '../notifications/email.queue.js';
import { OutboxRepository, type OutboxRow } from './outbox.repository.js';

const POLL_MS = 1_000;
const BATCH = 100;
const REDIS_TIMEOUT_MS = 3_000;
const DAY_SECONDS = 24 * 60 * 60;

/**
 * Moves outbox rows into BullMQ (ADR-0007). The outbox ID is the job ID, so handing a row over
 * twice (for example after a crash) still runs it once. While Redis is down, rows stay pending.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('OutboxRelay');
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> = Promise.resolve();
  private stopping = false;
  private failing = false;

  constructor(
    private readonly outbox: OutboxRepository,
    @InjectQueue(EMAIL_QUEUE) private readonly emails: Queue,
  ) {}

  onApplicationBootstrap(): void {
    this.schedule(0);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private schedule(delayMs: number): void {
    if (this.stopping) return;
    this.timer = setTimeout(() => {
      this.running = this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    let moved = 0;
    try {
      moved = await this.outbox.dispatchPending(BATCH, (rows) =>
        withTimeout(this.enqueue(rows), REDIS_TIMEOUT_MS),
      );
      if (this.failing) this.logger.log('Dispatching again');
      this.failing = false;
    } catch (error) {
      // Logged once per outage, not every second.
      if (!this.failing) this.logger.warn({ err: error }, 'Could not dispatch; rows stay pending');
      this.failing = true;
    }
    this.schedule(moved === BATCH ? 0 : POLL_MS);
  }

  private async enqueue(rows: OutboxRow[]): Promise<void> {
    await this.emails.addBulk(
      rows.map((row) => ({
        name: row.type,
        data: row.payload,
        opts: {
          jobId: row.id,
          attempts: 8,
          backoff: { type: 'exponential', delay: 2_000 },
          // Finished jobs are kept for a day, so a repeated hand-over is recognised.
          removeOnComplete: { age: DAY_SECONDS },
        },
      })),
    );
  }
}
