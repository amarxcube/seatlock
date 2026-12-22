import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

export const SYSTEM_QUEUE = 'system';
const HEARTBEAT = 'heartbeat';

/** Last time the heartbeat job ran; lets tests (and later, metrics) see the queue path working. */
@Injectable()
export class HeartbeatState {
  lastBeatAt: Date | null = null;
}

const REDIS_WARNING_MS = 5_000;

/**
 * Registers the repeatable heartbeat job (upserting is idempotent). It runs in the background, so
 * the worker still starts when Redis is down, and again on every reconnect, because a Redis
 * restart can lose the schedule (staging's Key Value keeps nothing, ADR-0015).
 */
@Injectable()
export class HeartbeatScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Heartbeat');
  private stopping = false;

  constructor(
    @InjectQueue(SYSTEM_QUEUE) private readonly queue: Queue,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    void this.keepRegistered();
  }

  onModuleDestroy(): void {
    this.stopping = true;
  }

  private async keepRegistered(): Promise<void> {
    const warning = setTimeout(
      () => this.logger.warn('Redis is unreachable; no jobs run until it is back'),
      REDIS_WARNING_MS,
    );
    try {
      // Resolves once Redis is first reachable, however long that takes.
      const client = await this.queue.getBackend().client;
      client.on('ready', () => void this.register());
      await this.register();
    } catch (error) {
      if (!this.stopping) this.logger.error({ err: error }, 'Could not connect to Redis');
    } finally {
      clearTimeout(warning);
    }
  }

  private async register(): Promise<void> {
    try {
      await this.queue.upsertJobScheduler(
        HEARTBEAT,
        { every: this.config.WORKER_HEARTBEAT_MS },
        { name: HEARTBEAT, opts: { removeOnComplete: 10, removeOnFail: 50 } },
      );
    } catch (error) {
      if (!this.stopping) this.logger.error({ err: error }, 'Could not schedule the heartbeat');
    }
  }
}

/** Proves the worker → BullMQ → Redis path end to end before real jobs arrive (Phase 1+). */
@Processor(SYSTEM_QUEUE)
export class SystemProcessor extends WorkerHost {
  private readonly logger = new Logger('Heartbeat');

  constructor(private readonly state: HeartbeatState) {
    super();
  }

  async process(job: Job): Promise<void> {
    if (job.name !== HEARTBEAT) return;
    this.state.lastBeatAt = new Date();
    this.logger.log({ jobId: job.id }, 'Worker heartbeat');
  }
}
