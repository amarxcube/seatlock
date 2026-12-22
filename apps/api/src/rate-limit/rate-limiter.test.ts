import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limiter.js';

describe('RateLimiter', () => {
  it('allows up to the limit, then blocks until the window ends', () => {
    const limiter = new RateLimiter();
    const hit = (now: number) => limiter.consume('a', 2, 1_000, now);
    expect(hit(0)).toMatchObject({ allowed: true, remaining: 1, resetSeconds: 1 });
    expect(hit(10)).toMatchObject({ allowed: true, remaining: 0 });
    expect(hit(999)).toMatchObject({ allowed: false, remaining: 0 });
    expect(hit(1_000)).toMatchObject({ allowed: true, remaining: 1 });
  });

  it('counts each key separately', () => {
    const limiter = new RateLimiter();
    limiter.consume('a', 1, 1_000, 0);
    expect(limiter.consume('b', 1, 1_000, 0).allowed).toBe(true);
  });
});
