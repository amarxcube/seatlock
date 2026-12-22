import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Redis } from 'ioredis';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { HeartbeatState, SystemProcessor } from '../src/worker/heartbeat.js';
import { WorkerModule } from '../src/worker/worker.module.js';
import { DEAD_REDIS, testConfig } from './helpers/app.js';

// A Redis database of its own, so wiping it can't disturb test files running in parallel.
const REDIS_DB = 5;

async function startWorker(redisUrl: string): Promise<INestApplicationContext> {
  const config = testConfig({ WORKER_HEARTBEAT_MS: '200', REDIS_URL: redisUrl });
  const worker = await NestFactory.createApplicationContext(WorkerModule.forRoot(config), {
    logger: false,
  });
  return worker.init();
}

describe('worker resilience', () => {
  let worker: INestApplicationContext | undefined;
  afterEach(() => worker?.close());

  it('starts even when Redis is unreachable', async () => {
    worker = await startWorker(DEAD_REDIS);
    expect(worker.get(HeartbeatState).lastBeatAt).toBeNull();
    // BullMQ's graceful close waits for Redis indefinitely. In production the supervisor's kill
    // after the grace period ends that wait (run-together.ts); here the test forces it.
    await worker.get(SystemProcessor).worker.close(true);
  }, 10_000);

  it('resumes the heartbeat after Redis restarts and loses its data', async () => {
    const url = `${inject('redisUrl')}/${REDIS_DB}`;
    worker = await startWorker(url);
    const state = worker.get(HeartbeatState);
    await expect.poll(() => state.lastBeatAt, { timeout: 10_000 }).not.toBeNull();

    // The same thing a restart does to the worker: data gone, connections dropped.
    const admin = new Redis(inject('redisUrl'));
    await admin.select(REDIS_DB);
    await admin.flushdb();
    const clients = String(await admin.client('LIST')).split('\n');
    const self = String(await admin.client('ID'));
    for (const line of clients) {
      const id = /^id=(\d+)/.exec(line)?.[1];
      if (id && id !== self && line.includes(` db=${REDIS_DB} `)) {
        await admin.client('KILL', 'ID', id);
      }
    }
    await admin.flushdb();
    admin.disconnect();

    const wipedAt = Date.now() + 1_000; // ignore a beat that was already under way
    await expect
      .poll(() => state.lastBeatAt?.getTime(), { timeout: 15_000 })
      .toBeGreaterThan(wipedAt);
  });
});
