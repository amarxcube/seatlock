import { describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5433/db',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: 'a-secret-that-is-long-enough-for-tests',
  SMTP_URL: 'smtp://localhost:1025',
};

describe('parseConfig (criterion 5)', () => {
  it('applies defaults to a minimal valid environment', () => {
    expect(parseConfig(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      LOG_LEVEL: 'info',
      WORKER_HEARTBEAT_MS: 60_000,
    });
  });

  it('coerces numeric strings', () => {
    expect(parseConfig({ ...valid, PORT: '8080' }).PORT).toBe(8080);
  });

  it('reduces WEB_ORIGIN to the bare origin that browsers send', () => {
    const origin = (WEB_ORIGIN: string) => parseConfig({ ...valid, WEB_ORIGIN }).WEB_ORIGIN;
    expect(origin('https://web.example.com/')).toBe('https://web.example.com');
    expect(origin('https://web.example.com/home')).toBe('https://web.example.com');
    expect(origin('http://localhost:5173')).toBe('http://localhost:5173');
  });

  it('lists every missing or invalid variable in one readable error', () => {
    const attempt = () => parseConfig({ REDIS_URL: 'http://not-redis', PORT: 'abc' });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/DATABASE_URL/);
    expect(attempt).toThrow(/REDIS_URL: must be a redis:\/\/ or rediss:\/\/ URL/);
    expect(attempt).toThrow(/WEB_ORIGIN/);
    expect(attempt).toThrow(/PORT/);
  });

  it('reads the trusted proxies as a list, and trusts none by default', () => {
    const list = (value: string) =>
      parseConfig({ ...valid, TRUSTED_PROXIES: value }).TRUSTED_PROXIES;
    expect(parseConfig(valid).TRUSTED_PROXIES).toEqual([]);
    expect(list('')).toEqual([]);
    expect(list('uniquelocal, 104.16.0.0/13,2a06:98c0::/29, 192.0.2.1')).toEqual([
      'uniquelocal',
      '104.16.0.0/13',
      '2a06:98c0::/29',
      '192.0.2.1',
    ]);
    for (const bad of ['1', 'true', '10.0.0.0/33', '0.0.0.0/0', '10.0.0.0/8/8', 'cloudflare']) {
      expect(() => list(bad)).toThrow(/TRUSTED_PROXIES: must list/);
    }
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => parseConfig({ ...valid, DATABASE_URL: 'mysql://u:p@h/db' })).toThrow(
      /DATABASE_URL: must be a postgres:\/\/ URL/,
    );
  });

  describe('in production', () => {
    const production = (extra: Record<string, string>) => () =>
      parseConfig({ ...valid, NODE_ENV: 'production', ...extra });

    it('refuses the JWT secret published in .env.example', () => {
      expect(production({ JWT_SECRET: 'dev-only-jwt-secret-not-for-production' })).toThrow(
        /JWT_SECRET: must not be the example value/,
      );
    });

    it('refuses to seed test accounts with the documented password', () => {
      expect(production({ SEED_ON_START: 'true' })).toThrow(/SEED_PASSWORD: is required/);
      expect(
        production({ SEED_ON_START: 'true', SEED_PASSWORD: 'chosen by the owner' }),
      ).not.toThrow();
    });
  });
});
