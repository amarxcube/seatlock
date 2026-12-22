import { randomInt } from 'node:crypto';
import { Global, Module, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { DestinationStream } from 'pino';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/bootstrap.js';
import { type AppConfig, parseConfig } from '../../src/config/env.js';
import { LOG_STREAM } from '../../src/logging/logger.module.js';
import { stores } from './stores.js';

/** Unreachable addresses, for testing behaviour when a dependency is down. */
export const DEAD_POSTGRES = 'postgresql://nobody:nothing@127.0.0.1:1/none';
export const DEAD_REDIS = 'redis://127.0.0.1:1';

export const WEB_ORIGIN = 'http://localhost:5173';

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return parseConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'fatal',
    ...stores(),
    SMTP_URL: inject('smtpUrl'),
    WEB_ORIGIN,
    JWT_SECRET: 'integration-test-secret-integration-test',
    TRUSTED_PROXIES: 'loopback',
    ...overrides,
  });
}

interface Extras {
  /** Routes that exist only in the test, behind the app's real guards, pipes and filters. */
  controllers?: Type[];
  /** Receives every log line instead of stdout. */
  logStream?: DestinationStream;
}

/** Boots the real HTTP app (same wiring as main.ts) against the test containers. */
export async function startApp(
  overrides: Record<string, string> = {},
  { controllers = [], logStream }: Extras = {},
): Promise<NestExpressApplication> {
  const config = testConfig(overrides);

  @Global()
  @Module({
    imports: [AppModule.forRoot(config)],
    controllers,
    providers: [{ provide: LOG_STREAM, useValue: logStream }],
    exports: [LOG_STREAM],
  })
  class TestRootModule {}

  const app = await NestFactory.create<NestExpressApplication>(TestRootModule, {
    bufferLogs: true,
  });
  await configureApp(app, config).init();
  return app;
}

/**
 * A random client address for X-Forwarded-For (tests trust one proxy), so that unrelated requests
 * don't share a rate limit.
 */
export function randomIp(): string {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}
