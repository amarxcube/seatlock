import { readFileSync } from 'node:fs';
import { Controller, Get } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { Roles } from '../src/auth/auth.decorators.js';
import { newOpaqueToken } from '../src/common/opaque-token.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { AccessTokenService } from '../src/sessions/access-token.service.js';
import { startApp, testConfig } from './helpers/app.js';
import {
  PASSWORD,
  newEmail,
  postAuth,
  refreshCookie,
  register,
  setCookie,
} from './helpers/auth.js';
import { expectContract } from './helpers/contract.js';

@Controller('role-test')
class RoleTestController {
  @Get('any')
  any() {
    return 'ok';
  }
  @Get('organizer')
  @Roles('organizer', 'admin')
  organizer() {
    return 'ok';
  }
  @Get('admin')
  @Roles('admin')
  admin() {
    return 'ok';
  }
}

describe('auth', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  beforeAll(async () => {
    app = await startApp({}, { controllers: [RoleTestController] });
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());

  const get = (path: string, token?: string) => {
    const req = request(app.getHttpServer()).get(`/api/v1${path}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const activeTokens = (userId: string) =>
    prisma.refreshToken.count({ where: { userId, revokedAt: null } });

  const refresh = (cookie: string) => postAuth(app, 'refresh', undefined, { cookie });
  /** Moves the user's replaced tokens past the 10 seconds in which they are accepted again. */
  const passGracePeriod = (userId: string) =>
    prisma.refreshToken.updateMany({
      where: { userId, revokedAt: { not: null } },
      data: { revokedAt: new Date(Date.now() - 10_001) },
    });

  describe('register', () => {
    it('creates a customer and signs them in with a strict cookie', async () => {
      const email = newEmail();
      const res = await postAuth(app, 'register', { email, password: PASSWORD, name: ' Ada ' });
      expect(res.status).toBe(201);
      expectContract(res, 'register');
      expect(res.body.user).toMatchObject({ email, name: 'Ada', role: 'customer' });
      expect(res.text).not.toContain('argon2');
      expect(res.headers['cache-control']).toBe('no-store');
      const cookie = setCookie(res);
      for (const attribute of [
        'HttpOnly',
        'Secure',
        'SameSite=Strict',
        'Path=/api/v1/auth',
        'Max-Age=604800',
      ]) {
        expect(cookie).toContain(attribute);
      }
    });

    it('stores an argon2id hash and only the hash of the refresh token', async () => {
      const user = await register(app);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { refreshTokens: true },
      });
      expect(row.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      expect(Buffer.from(row.refreshTokens[0]!.tokenHash).toString('utf8')).not.toContain(
        user.refreshToken,
      );
    });

    it('rejects an email that is taken, ignoring case', async () => {
      const { email } = await register(app);
      const body = { email: email.toUpperCase(), password: PASSWORD, name: 'X' };
      const res = await postAuth(app, 'register', body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('EMAIL_TAKEN');
      expectContract(res, 'register');
    });

    it('lets only one of several simultaneous sign-ups with one email succeed', async () => {
      const body = { email: newEmail(), password: PASSWORD, name: 'X' };
      const all = await Promise.all(
        Array.from({ length: 5 }, () => postAuth(app, 'register', body)),
      );
      expect(all.map((res) => res.status).sort()).toEqual([201, 409, 409, 409, 409]);
    });

    it.each(['password123', 'PASSWORD123', 'short'])(
      'rejects the weak password %s',
      async (password) => {
        const res = await postAuth(app, 'register', { email: newEmail(), password, name: 'X' });
        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([expect.objectContaining({ path: 'password' })]);
        expectContract(res, 'register');
      },
    );
  });

  describe('login', () => {
    it('signs in with the right password', async () => {
      const { email } = await register(app);
      const res = await postAuth(app, 'login', { email, password: PASSWORD });
      expect(res.status).toBe(200);
      expectContract(res, 'login');
      expect((await get('/me', res.body.accessToken)).status).toBe(200);
    });

    it('answers the same for a wrong password and an unknown email (criterion 3)', async () => {
      const { email } = await register(app);
      const wrong = await postAuth(app, 'login', { email, password: 'not the password' });
      const unknown = await postAuth(app, 'login', { email: newEmail(), password: PASSWORD });
      expectContract(wrong, 'login');
      const visible = ({ status, body }: typeof wrong) => ({ status, ...body, requestId: null });
      expect(visible(wrong)).toEqual(visible(unknown));
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    });

    it('refuses a disabled user, but only after the right password (criterion 4)', async () => {
      const { id, email } = await register(app);
      await prisma.user.update({ where: { id }, data: { status: 'disabled' } });
      const right = await postAuth(app, 'login', { email, password: PASSWORD });
      expect([right.status, right.body.code]).toEqual([403, 'ACCOUNT_DISABLED']);
      expectContract(right, 'login');
      const wrong = await postAuth(app, 'login', { email, password: 'not the password' });
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    });
  });

  describe('refresh', () => {
    it('rotates the token', async () => {
      const user = await register(app);
      const res = await postAuth(app, 'refresh', undefined, { cookie: user.refreshToken });
      expect(res.status).toBe(200);
      expectContract(res, 'refresh');
      expect(refreshCookie(res)).not.toBe(user.refreshToken);
      expect(await activeTokens(user.id)).toBe(1);
      const again = await postAuth(app, 'refresh', undefined, { cookie: refreshCookie(res) });
      expect(again.status).toBe(200);
    });

    it('revokes the whole family when a used token comes back (criterion 1)', async () => {
      const user = await register(app);
      const rotated = await refresh(user.refreshToken);
      await passGracePeriod(user.id);
      const reused = await refresh(user.refreshToken);
      expect([reused.status, reused.body.code]).toEqual([401, 'REFRESH_INVALID']);
      expectContract(reused, 'refresh');
      expect(refreshCookie(reused)).toBe('');
      expect(await activeTokens(user.id)).toBe(0);
      expect((await refresh(refreshCookie(rotated))).status).toBe(401);
    });

    it("leaves the user's other logins alone when one family is revoked", async () => {
      const user = await register(app);
      const other = await postAuth(app, 'login', { email: user.email, password: PASSWORD });
      await refresh(user.refreshToken);
      await passGracePeriod(user.id);
      expect((await refresh(user.refreshToken)).status).toBe(401);
      expect((await refresh(refreshCookie(other))).status).toBe(200);
    });

    describe('within 10 seconds of being replaced (ADR-0018)', () => {
      it('accepts the token again when the response was lost', async () => {
        const user = await register(app);
        await refresh(user.refreshToken); // the browser never sees this response
        await refresh(user.refreshToken); // nor this one
        const res = await refresh(user.refreshToken);
        expect(res.status).toBe(200);
        expect(await activeTokens(user.id)).toBe(1);
        await passGracePeriod(user.id);
        expect((await refresh(refreshCookie(res))).status).toBe(200);
      });

      it('still catches a thief when the real user refreshes next', async () => {
        const user = await register(app);
        const real = await refresh(user.refreshToken);
        const thief = await refresh(user.refreshToken);
        expect(thief.status).toBe(200);
        await passGracePeriod(user.id);
        expect((await refresh(refreshCookie(real))).status).toBe(401);
        expect((await refresh(refreshCookie(thief))).status).toBe(401);
        expect(await activeTokens(user.id)).toBe(0);
      });

      it('refuses the token once the session was logged out', async () => {
        const user = await register(app);
        const next = await refresh(user.refreshToken);
        await postAuth(app, 'logout', undefined, { cookie: refreshCookie(next) });
        expect((await refresh(user.refreshToken)).status).toBe(401);
        expect(await activeTokens(user.id)).toBe(0);
      });

      it('leaves one working token when it is sent many times at once (criterion 2)', async () => {
        const user = await register(app);
        const all = await Promise.all(Array.from({ length: 10 }, () => refresh(user.refreshToken)));
        expect(all.map((res) => res.status)).toEqual(Array(10).fill(200));
        expect(await activeTokens(user.id)).toBe(1);
      });

      it.each(['logout', 'password reset'])(
        'leaves nothing active when a %s races many refreshes',
        async (ending) => {
          const survivors: number[] = [];
          for (let round = 0; round < 25; round += 1) {
            const user = await register(app);
            const next = await refresh(user.refreshToken);
            const reset = newOpaqueToken();
            await prisma.passwordResetToken.create({
              data: {
                userId: user.id,
                tokenHash: reset.tokenHash,
                expiresAt: new Date(Date.now() + 60_000),
              },
            });
            const end = () =>
              ending === 'logout'
                ? postAuth(app, 'logout', undefined, { cookie: refreshCookie(next) })
                : postAuth(app, 'reset-password', {
                    token: reset.token,
                    password: 'another fine passphrase',
                  });
            const hammer = async () => {
              for (let i = 0; i < 4; i += 1) await refresh(user.refreshToken);
            };
            const [ended] = await Promise.all([end(), ...Array.from({ length: 8 }, hammer)]);
            expect(ended.status).toBe(204);
            survivors.push(await activeTokens(user.id));
          }
          expect(survivors).toEqual(Array(25).fill(0));
        },
      );
    });

    it('leaves nothing active when a logout races a refresh', async () => {
      for (let round = 0; round < 10; round += 1) {
        const user = await register(app);
        await Promise.all([
          postAuth(app, 'refresh', undefined, { cookie: user.refreshToken }),
          postAuth(app, 'logout', undefined, { cookie: user.refreshToken }),
        ]);
        expect(await activeTokens(user.id)).toBe(0);
      }
    });

    it.each([
      ['a disabled user (criterion 4)', { user: { update: { status: 'disabled' as const } } }],
      ['an expired token', { expiresAt: new Date(Date.now() - 1000) }],
    ])('refuses %s', async (_name, data) => {
      const user = await register(app);
      const token = await prisma.refreshToken.findFirstOrThrow({ where: { userId: user.id } });
      await prisma.refreshToken.update({ where: { id: token.id }, data });
      const res = await postAuth(app, 'refresh', undefined, { cookie: user.refreshToken });
      expect([res.status, res.body.code]).toEqual([401, 'REFRESH_INVALID']);
    });

    it.each([undefined, 'made-up'])('refuses the cookie %s', async (cookie) => {
      const res = await postAuth(app, 'refresh', undefined, cookie ? { cookie } : {});
      expect([res.status, res.body.code]).toEqual([401, 'REFRESH_INVALID']);
    });
  });

  describe('logout', () => {
    it('ends the session and clears the cookie', async () => {
      const user = await register(app);
      const res = await postAuth(app, 'logout', undefined, { cookie: user.refreshToken });
      expect(res.status).toBe(204);
      expectContract(res, 'logout');
      expect(setCookie(res)).toMatch(/^sl_refresh=;.*Expires=Thu, 01 Jan 1970/);
      expect(await activeTokens(user.id)).toBe(0);
    });

    it('succeeds without a session', async () => {
      expect((await postAuth(app, 'logout')).status).toBe(204);
    });
  });

  describe('/me', () => {
    it('counts profile changes, but not sign-ins, as updates', async () => {
      const user = await register(app);
      const updatedAt = async () =>
        (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).updatedAt.getTime();
      const before = await updatedAt();
      await postAuth(app, 'login', { email: user.email, password: PASSWORD });
      expect(await updatedAt()).toBe(before);
      await prisma.user.update({ where: { id: user.id }, data: { name: 'New Name' } });
      expect(await updatedAt()).toBeGreaterThan(before);
    });

    it('returns and updates the profile', async () => {
      const user = await register(app);
      const me = await get('/me', user.accessToken);
      expectContract(me, 'getMe');
      expect(me.body.email).toBe(user.email);

      const patch = (body: object) =>
        request(app.getHttpServer())
          .patch('/api/v1/me')
          .set('Authorization', `Bearer ${user.accessToken}`)
          .send(body);
      const updated = await patch({ name: 'New Name', role: 'admin' });
      expectContract(updated, 'updateMe');
      expect(updated.body).toMatchObject({ name: 'New Name', role: 'customer' });
      const empty = await patch({});
      expect(empty.status).toBe(400);
      expectContract(empty, 'updateMe');
    });

    it('rejects a missing, forged, unsigned or expired token', async () => {
      const { id } = await register(app);
      const jwt = app.get(JwtService, { strict: false });
      const secret = testConfig().JWT_SECRET;
      const claims = { sub: id, role: 'admin' };
      const none = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(claims))}.`;
      const cases: [string | undefined, string][] = [
        [undefined, 'UNAUTHENTICATED'],
        ['garbage', 'UNAUTHENTICATED'],
        [none, 'UNAUTHENTICATED'],
        [jwt.sign(claims, { secret: 'x'.repeat(40) }), 'UNAUTHENTICATED'],
        [jwt.sign(claims, { secret, expiresIn: -1 }), 'TOKEN_EXPIRED'],
      ];
      for (const [token, code] of cases) {
        const res = await get('/me', token);
        expect([res.status, res.body.code]).toEqual([401, code]);
        expectContract(res, 'getMe');
      }
    });
  });

  describe('roles (criterion 5)', () => {
    it.each([
      ['customer', { any: 200, organizer: 403, admin: 403 }],
      ['organizer', { any: 200, organizer: 200, admin: 403 }],
      ['admin', { any: 200, organizer: 200, admin: 200 }],
    ] as const)('%s reaches only their own routes', async (role, expected) => {
      const { id } = await register(app);
      const token = await app.get(AccessTokenService, { strict: false }).sign({ id, role });
      for (const [route, status] of Object.entries(expected)) {
        expect((await get(`/role-test/${route}`, token)).status).toBe(status);
      }
    });

    it('requires a sign-in on routes that say nothing about access', async () => {
      expect((await get('/role-test/any')).status).toBe(401);
    });
  });

  describe('rate limits (criterion 10)', () => {
    const attempt = (ip: string, email = newEmail()) =>
      postAuth(app, 'login', { email, password: 'whatever it is' }, { ip });

    it('blocks the sixth login attempt in a minute from one address', async () => {
      const statuses = [];
      for (let i = 0; i < 5; i += 1) statuses.push((await attempt('192.0.2.1')).status);
      expect(statuses).toEqual([401, 401, 401, 401, 401]);

      const blocked = await attempt('192.0.2.1');
      expect([blocked.status, blocked.body.code]).toEqual([429, 'RATE_LIMITED']);
      expectContract(blocked, 'login');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(blocked.headers['ratelimit-limit']).toBe('5');
      expect(blocked.headers['ratelimit-remaining']).toBe('0');
      expect((await attempt('192.0.2.2')).status).toBe(401);
    });

    it("ignores addresses a client adds in front of the trusted proxy's", async () => {
      const statuses = [];
      for (let i = 0; i < 6; i += 1) {
        statuses.push((await attempt(`203.0.113.${i}, 192.0.2.3`)).status);
      }
      expect(statuses.at(-1)).toBe(429);
    });

    it('limits attempts on one account from many addresses', async () => {
      const email = newEmail();
      const statuses = [];
      for (let i = 0; i < 21; i += 1) {
        const variant = i % 2 ? email.toUpperCase() : email;
        statuses.push((await attempt(`198.51.100.${i}`, variant)).status);
      }
      expect(statuses.slice(0, 20).every((status) => status === 401)).toBe(true);
      expect(statuses[20]).toBe(429);
    });
  });
});

describe('client address on staging', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    const blueprint = parse(
      readFileSync(new URL('../../../render.yaml', import.meta.url), 'utf8'),
    ) as { services: { envVars?: { key: string; value?: string }[] }[] };
    const setting = blueprint.services
      .flatMap((service) => service.envVars ?? [])
      .find(({ key }) => key === 'TRUSTED_PROXIES');
    app = await startApp({ TRUSTED_PROXIES: `loopback, ${setting?.value}` });
  });
  afterAll(() => app.close());

  /** How many attempts the limiter says are left for the client it recognised. */
  const remaining = async (forwardedFor: string) => {
    const body = { token: 'made-up', password: PASSWORD };
    const res = await postAuth(app, 'reset-password', body, { ip: forwardedFor });
    return Number(res.headers['ratelimit-remaining']);
  };

  it('is the same directly and through the web app, and cannot be faked', async () => {
    const direct = '104.22.17.40, 10.21.157.68';
    const throughWeb = '2a06:98c0:3600::103, 172.68.1.1, 10.21.157.68';
    expect(await remaining(`192.0.2.10, ${direct}`)).toBe(4);
    expect(await remaining(`192.0.2.10, ${throughWeb}`)).toBe(3);
    expect(await remaining(`198.51.100.1, 192.0.2.10, ${direct}`)).toBe(2);
    expect(await remaining(`198.51.100.2, 192.0.2.10, ${throughWeb}`)).toBe(1);
    expect(await remaining(`192.0.2.11, ${direct}`)).toBe(4);
  });
});
