import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SEED_USERS, seedUsers } from '../src/seed-users.js';
import { startApp } from './helpers/app.js';
import { postAuth, refreshCookie, register } from './helpers/auth.js';

describe('seed', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(() => app.close());

  const login = (email: string, password: string) => postAuth(app, 'login', { email, password });

  it('takes over an address someone registered first and ends their sessions', async () => {
    const squatter = await register(app, 'admin@seatlock.dev');
    await seedUsers(app.get(PrismaService), 'the seed password');

    const refresh = await postAuth(app, 'refresh', undefined, { cookie: squatter.refreshToken });
    expect(refresh.status).toBe(401);
    const admin = await login('admin@seatlock.dev', 'the seed password');
    expect(admin.body.user.role).toBe('admin');
  });

  it('can run again without duplicates, changing the password but keeping testers logged in', async () => {
    const prisma = app.get(PrismaService);
    await seedUsers(prisma, 'the seed password');
    const session = await login('customer1@seatlock.dev', 'the seed password');
    await seedUsers(prisma, 'another seed password');

    expect(await prisma.user.count()).toBe(SEED_USERS.length);
    const refresh = await postAuth(app, 'refresh', undefined, { cookie: refreshCookie(session) });
    expect(refresh.status).toBe(200);
    expect((await login('customer1@seatlock.dev', 'the seed password')).status).toBe(401);
    expect((await login('customer1@seatlock.dev', 'another seed password')).status).toBe(200);
  });
});
