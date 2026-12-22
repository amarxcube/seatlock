import { BullModule } from '@nestjs/bullmq';
import { type DynamicModule, Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { LoggerModule } from '../logging/logger.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OutboxModule } from '../outbox/outbox.module.js';
import { OutboxRelayModule } from '../outbox/outbox-relay.module.js';
import { PasswordResetModule } from '../password-reset/password-reset.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { SessionsModule } from '../sessions/sessions.module.js';
import { CleanupService } from './cleanup.service.js';
import { HeartbeatState, SYSTEM_QUEUE, SystemProcessor, SystemScheduler } from './system-queue.js';

/** The worker process (worker.ts): queue processors and the outbox relay, and later the sweeper. */
@Module({})
export class WorkerModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggerModule,
        PrismaModule,
        BullModule.forRoot({ connection: { url: config.REDIS_URL } }),
        BullModule.registerQueue({ name: SYSTEM_QUEUE }),
        OutboxModule,
        OutboxRelayModule,
        NotificationsModule,
        SessionsModule,
        PasswordResetModule,
      ],
      providers: [HeartbeatState, SystemScheduler, SystemProcessor, CleanupService],
    };
  }
}
