export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
}

const PURGE_AT = 10_000;

/**
 * Counts requests per key in fixed windows, in this process's memory. That's exact while staging
 * runs one instance; Phase 7 moves the counts to Redis and keeps this as the fallback.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; endsAt: number }>();

  consume(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
    if (this.windows.size >= PURGE_AT) this.purge(now);
    let window = this.windows.get(key);
    if (!window || window.endsAt <= now) {
      window = { count: 0, endsAt: now + windowMs };
      this.windows.set(key, window);
    }
    window.count += 1;
    return {
      allowed: window.count <= limit,
      limit,
      remaining: Math.max(0, limit - window.count),
      resetSeconds: Math.ceil((window.endsAt - now) / 1000),
    };
  }

  private purge(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.endsAt <= now) this.windows.delete(key);
    }
  }
}
