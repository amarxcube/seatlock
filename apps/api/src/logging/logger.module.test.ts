import { describe, expect, it } from 'vitest';
import { isHealthCheck } from './logger.module.js';

describe('isHealthCheck', () => {
  it('skips logging for health probes only', () => {
    expect(isHealthCheck('/api/v1/health/ready')).toBe(true);
    expect(isHealthCheck('/api/v1/events')).toBe(false);
  });

  it('cannot be triggered from the query string', () => {
    expect(isHealthCheck('/api/v1/auth/login?x=/health/')).toBe(false);
  });
});
