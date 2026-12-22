import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/** The Prisma client for the app. Raw SQL is only allowed in the holds/inventory/payments/outbox repositories. */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({
      adapter: new PrismaPg({
        connectionString: config.DATABASE_URL,
        connectionTimeoutMillis: 5_000,
      }),
    });
  }

  // Not onModuleDestroy: that runs before the HTTP server and the BullMQ workers have finished their
  // in-flight work. Global modules shut down last, so this runs after both.
  async onApplicationShutdown(): Promise<void> {
    await this.$disconnect();
  }
}
