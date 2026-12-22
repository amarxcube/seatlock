import { type Server, type Socket, connect, createServer } from 'node:net';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { CleanupService } from '../src/worker/cleanup.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { newOpaqueToken } from '../src/common/opaque-token.js';
import { PasswordService } from '../src/users/password.service.js';
import { WorkerModule } from '../src/worker/worker.module.js';
import { WEB_ORIGIN, startApp, testConfig } from './helpers/app.js';
import { PASSWORD, newEmail, postAuth, register } from './helpers/auth.js';
import { expectContract } from './helpers/contract.js';
import { stores } from './helpers/stores.js';

const NEW_PASSWORD = 'an even better passphrase';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Forwards to the real Redis and can be cut off, to simulate an outage without stopping it. */
class RedisProxy {
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();
  port = 0;

  async up(): Promise<void> {
    const target = new URL(stores().REDIS_URL);
    this.server = createServer((client) => {
      const upstream = connect(Number(target.port), target.hostname);
      for (const [from, to] of [
        [client, upstream],
        [upstream, client],
      ] as const) {
        this.sockets.add(from);
        from.on('error', () => to.destroy()).on('close', () => to.destroy());
        from.pipe(to);
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(this.port, '127.0.0.1', resolve));
    this.port = (this.server.address() as { port: number }).port;
  }

  async down(): Promise<void> {
    const closed = new Promise((resolve) => this.server?.close(resolve));
    this.sockets.forEach((socket) => socket.destroy());
    this.sockets.clear();
    await closed;
  }

  get url(): string {
    return `redis://127.0.0.1:${this.port}${new URL(stores().REDIS_URL).pathname}`;
  }
}

describe('password reset', () => {
  let app: NestExpressApplication;
  let worker: INestApplicationContext;
  let prisma: PrismaService;
  const redis = new RedisProxy();
  const logs: string[] = [];

  beforeAll(async () => {
    await redis.up();
    app = await startApp(
      { LOG_LEVEL: 'trace' },
      { logStream: { write: (line) => logs.push(line) } },
    );
    prisma = app.get(PrismaService);
    worker = await NestFactory.createApplicationContext(
      WorkerModule.forRoot(testConfig({ REDIS_URL: redis.url })),
      { logger: false },
    );
    worker = await worker.init();
  });
  afterAll(() => Promise.all([app.close(), worker.close().then(() => redis.down())]));

  const forgot = (email: string) => postAuth(app, 'forgot-password', { email });
  const reset = (token: string, password = NEW_PASSWORD) =>
    postAuth(app, 'reset-password', { token, password });
  const login = (email: string, password: string) => postAuth(app, 'login', { email, password });

  async function mailbox(email: string): Promise<{ ID: string; Subject: string }[]> {
    const query = encodeURIComponent(`to:"${email}"`);
    const res = await fetch(`${inject('mailpitUrl')}/api/v1/search?query=${query}`);
    return ((await res.json()) as { messages: { ID: string; Subject: string }[] }).messages;
  }

  async function tokenFromEmail(email: string): Promise<string> {
    await expect.poll(async () => (await mailbox(email)).length, { timeout: 15_000 }).toBe(1);
    const [message] = await mailbox(email);
    const res = await fetch(`${inject('mailpitUrl')}/api/v1/message/${message!.ID}`);
    const { Text } = (await res.json()) as { Text: string };
    const token = new RegExp(`${WEB_ORIGIN}/reset-password#token=([\\w-]{43})\\s`).exec(Text)?.[1];
    if (!token) throw new Error(`No reset link in: ${Text}`);
    return token;
  }

  async function requestToken(email: string): Promise<string> {
    expect((await forgot(email)).status).toBe(202);
    return tokenFromEmail(email);
  }

  it('emails a link that sets a new password and ends all sessions (criteria 7, 9)', async () => {
    const user = await register(app);
    const token = await requestToken(user.email);

    const res = await reset(token);
    expect(res.status).toBe(204);
    expectContract(res, 'resetPassword');
    expect((await login(user.email, PASSWORD)).status).toBe(401);
    expect((await login(user.email, NEW_PASSWORD)).status).toBe(200);
    const old = await postAuth(app, 'refresh', undefined, { cookie: user.refreshToken });
    expect(old.status).toBe(401);

    const again = await reset(token);
    expect([again.status, again.body.code]).toEqual([401, 'RESET_TOKEN_INVALID']);
    expectContract(again, 'resetPassword');
  });

  it('uses a link once, even when it is submitted twice at the same moment', async () => {
    const user = await register(app);
    const token = await requestToken(user.email);
    const both = await Promise.all([reset(token), reset(token)]);
    expect(both.map((res) => res.status).sort()).toEqual([204, 401]);
  });

  it('accepts only one of two different links used at the same moment', async () => {
    for (let round = 0; round < 10; round += 1) {
      const user = await register(app);
      const links = [newOpaqueToken(), newOpaqueToken()];
      await prisma.passwordResetToken.createMany({
        data: links.map(({ tokenHash }) => ({
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + 60_000),
        })),
      });
      const both = await Promise.all(links.map(({ token }) => reset(token)));
      expect(both.map((res) => res.status).sort()).toEqual([204, 401]);
    }
  });

  it('leaves no session for a login that checked the old password during the reset', async () => {
    const user = await register(app);
    const token = await requestToken(user.email);
    const passwords = app.get(PasswordService);
    const matches = passwords.matches.bind(passwords);
    const spy = vi.spyOn(passwords, 'matches').mockImplementationOnce(async (...args) => {
      const valid = await matches(...args);
      expect((await reset(token)).status).toBe(204);
      return valid;
    });
    const res = await login(user.email, PASSWORD);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
    expect([res.status, res.body.code]).toEqual([401, 'INVALID_CREDENTIALS']);
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
      0,
    );
  });

  it('refuses a link after 30 minutes, and one that was made up (criterion 9)', async () => {
    const user = await register(app);
    const token = await requestToken(user.email);
    const row = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
    const lifetime = row.expiresAt.getTime() - row.createdAt.getTime();
    expect(Math.abs(lifetime - 30 * 60_000)).toBeLessThan(5_000);
    await prisma.passwordResetToken.update({
      where: { id: row.id },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    expect((await reset(token)).body.code).toBe('RESET_TOKEN_INVALID');
    expect((await reset('made-up')).body.code).toBe('RESET_TOKEN_INVALID');
  });

  it('keeps the link usable after a password that is too common', async () => {
    const user = await register(app);
    const token = await requestToken(user.email);
    const common = await reset(token, 'password123');
    expect(common.status).toBe(400);
    expectContract(common, 'resetPassword');
    expect((await reset(token)).status).toBe(204);
  });

  it('answers the same for unknown emails and sends nothing (criterion 3)', async () => {
    const { email } = await register(app);
    const unknownEmail = newEmail();
    const [known, unknown] = [await forgot(email), await forgot(unknownEmail)];
    expectContract(known, 'forgotPassword');
    expect([unknown.status, unknown.text]).toEqual([known.status, known.text]);
    await tokenFromEmail(email); // the known one went out, so the other would have too
    expect(await mailbox(unknownEmail)).toEqual([]);
  });

  it('delivers after a Redis outage (criterion 8)', async () => {
    const { id, email } = await register(app);
    await redis.down();
    expect((await forgot(email)).status).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 5_000)); // longer than one relay attempt
    const pending = await prisma.outbox.findMany({
      where: { dispatchedAt: null, payload: { equals: { userId: id } } },
    });
    expect(pending).toHaveLength(1);
    expect(await mailbox(email)).toEqual([]);

    await redis.up();
    await tokenFromEmail(email);
    await expect
      .poll(
        async () =>
          (await prisma.outbox.findUnique({ where: { id: pending[0]!.id } }))?.dispatchedAt,
      )
      .not.toBeNull();
  });

  it('keeps passwords, tokens and cookies out of logs, outbox and jobs (criterion 11)', async () => {
    const user = await register(app);
    await login(user.email, PASSWORD);
    await postAuth(app, 'refresh', undefined, { cookie: user.refreshToken });
    const token = await requestToken(user.email);
    await reset(token);

    const queue = new Queue('email', { connection: { url: stores().REDIS_URL } });
    const jobs = await queue.getJobs();
    await queue.close();
    const stored = JSON.stringify([
      jobs.map((job) => [job.name, job.data, job.returnvalue]),
      await prisma.outbox.findMany(),
    ]);
    expect(stored).toContain(user.id);
    expect(logs.join('')).toContain('/api/v1/auth/login');
    for (const secret of [PASSWORD, NEW_PASSWORD, user.accessToken, user.refreshToken, token]) {
      expect(logs.join('')).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
  });

  it('removes old tokens and dispatched rows, and keeps current ones', async () => {
    const user = await register(app);
    const ago = (days: number) => new Date(Date.now() - days * DAY_MS);
    const refresh = (n: number, data: { expiresAt: Date; revokedAt?: Date }) =>
      prisma.refreshToken.create({
        data: { userId: user.id, familyId: user.id, tokenHash: new Uint8Array([n]), ...data },
      });
    await refresh(1, { expiresAt: ago(31) });
    await refresh(2, { expiresAt: ago(-1), revokedAt: ago(31) });
    await refresh(3, { expiresAt: ago(29) });
    const keep = { userId: user.id, tokenHash: new Uint8Array([4]), expiresAt: ago(0) };
    const drop = { ...keep, tokenHash: new Uint8Array([5]), createdAt: ago(2) };
    await prisma.passwordResetToken.createMany({ data: [keep, drop] });
    const sent = (days: number) => ({ type: 'test', payload: {}, dispatchedAt: ago(days) });
    await prisma.outbox.createMany({ data: [sent(6), sent(8)] });

    await worker.get(CleanupService).run();

    const where = { userId: user.id };
    expect(await prisma.refreshToken.count({ where })).toBe(2); // the login's own, and number 3
    expect(await prisma.passwordResetToken.count({ where })).toBe(1);
    expect(await prisma.outbox.count({ where: { type: 'test' } })).toBe(1);
  });
});
