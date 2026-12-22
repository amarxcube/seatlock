import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Queue } from 'bullmq';
import { describe, expect, it } from 'vitest';
import { ConfigModule } from '../src/config/config.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { testConfig } from './helpers/app.js';

const QUEUE = 'shutdown-test';

/** A transaction that is still open when the shutdown starts. */
@Injectable()
class SlowWork {
  started = false;
  finished = false;

  constructor(private readonly prisma: PrismaService) {}

  async run(): Promise<string> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1`;
      this.started = true;
      await new Promise((resolve) => setTimeout(resolve, 500));
      await tx.$queryRaw`SELECT 1`;
    });
    this.finished = true;
    return 'done';
  }
}

@Controller('slow')
class SlowController {
  constructor(private readonly work: SlowWork) {}
  @Get()
  get(): Promise<string> {
    return this.work.run();
  }
}

@Processor(QUEUE)
class SlowProcessor extends WorkerHost {
  constructor(private readonly work: SlowWork) {
    super();
  }
  process(): Promise<string> {
    return this.work.run();
  }
}

@Injectable()
class Producer {
  constructor(@InjectQueue(QUEUE) readonly queue: Queue) {}
}

describe('graceful shutdown', () => {
  it('lets an in-flight request finish its transaction before the database closes', async () => {
    @Module({
      imports: [ConfigModule.forRoot(testConfig()), PrismaModule],
      controllers: [SlowController],
      providers: [SlowWork],
    })
    class ApiModule {}
    const app = await NestFactory.create(ApiModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    const response = fetch(`${await app.getUrl()}/slow`);
    await expect.poll(() => app.get(SlowWork).started, { interval: 10 }).toBe(true);

    await app.close();
    expect((await response).status).toBe(200);
  });

  it('lets a running job finish its transaction before the database closes', async () => {
    const config = testConfig();
    @Module({
      imports: [
        ConfigModule.forRoot(config),
        PrismaModule,
        BullModule.forRoot({ connection: { url: config.REDIS_URL } }),
        BullModule.registerQueue({ name: QUEUE }),
      ],
      providers: [SlowWork, SlowProcessor, Producer],
    })
    class JobsModule {}
    const worker = await NestFactory.createApplicationContext(JobsModule, { logger: false });
    await worker.get(Producer).queue.add('slow', {});
    const work = worker.get(SlowWork);
    await expect.poll(() => work.started, { interval: 10, timeout: 10_000 }).toBe(true);

    await worker.close();
    expect(work.finished).toBe(true);
  });
});
