import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AppError } from '../common/app-error.js';
import { RateLimiter, type RateLimitResult } from './rate-limiter.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

interface Rule {
  limit: number;
  windowMs: number;
  /** What to count by; undefined skips the rule. */
  key: (req: Request, route: string) => string | undefined;
}

const RULES = 'rate-limit:rules';

/** Limits from docs/api.md §6. */
export const RateLimit = (...rules: Rule[]) => SetMetadata(RULES, rules);

/** Per client address and endpoint. */
export const perIp = (limit: number, windowMs: number): Rule => ({
  limit,
  windowMs,
  key: (req, route) => `ip:${route}:${req.ip}`,
});

/** Per email address in the body, across all endpoints that use this rule. */
export const perEmail = (limit: number, windowMs: number): Rule => ({
  limit,
  windowMs,
  key: (req) => {
    // Runs before validation, so the body can be anything.
    const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
    return typeof email === 'string'
      ? `email:${email.trim().toLowerCase().slice(0, 254)}`
      : undefined;
  },
});

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly limiter = new RateLimiter();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const rules = this.reflector.get<Rule[] | undefined>(RULES, context.getHandler());
    if (!rules) return true;
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const route = `${context.getClass().name}.${context.getHandler().name}`;

    let tightest: RateLimitResult | undefined;
    for (const rule of rules) {
      const key = rule.key(req, route);
      if (key === undefined) continue;
      const result = this.limiter.consume(key, rule.limit, rule.windowMs);
      if (!tightest || result.remaining < tightest.remaining || !result.allowed) tightest = result;
      if (!result.allowed) break;
    }
    if (!tightest) return true;

    const res = http.getResponse<Response>();
    res.setHeader('RateLimit-Limit', tightest.limit);
    res.setHeader('RateLimit-Remaining', tightest.remaining);
    res.setHeader('RateLimit-Reset', tightest.resetSeconds);
    if (tightest.allowed) return true;
    res.setHeader('Retry-After', tightest.resetSeconds);
    throw new AppError('RATE_LIMITED');
  }
}
