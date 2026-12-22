import { describe, expect, it } from 'vitest';
import { LoginRequest, RegisterRequest, UpdateMeRequest } from './auth.js';

const valid = { email: 'ada@example.com', password: 'correct horse', name: 'Ada' };

describe('auth input rules', () => {
  it('trims the email and name but never the password', () => {
    const parsed = RegisterRequest.parse({
      email: ' ada@example.com ',
      password: ' padded pass ',
      name: ' Ada ',
    });
    expect(parsed).toEqual({ email: 'ada@example.com', password: ' padded pass ', name: 'Ada' });
  });

  it.each([
    ['a short password', { ...valid, password: 'short' }, 'password'],
    ['an overlong password', { ...valid, password: 'x'.repeat(129) }, 'password'],
    ['an invalid email', { ...valid, email: 'ada@' }, 'email'],
    ['a blank name', { ...valid, name: '   ' }, 'name'],
  ])('rejects %s', (_label, input, field) => {
    const result = RegisterRequest.safeParse(input);
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([field]);
  });

  it('does not apply the password policy at login', () => {
    expect(LoginRequest.safeParse({ email: valid.email, password: 'x' }).success).toBe(true);
  });

  it('requires something to update', () => {
    expect(UpdateMeRequest.safeParse({}).success).toBe(false);
  });
});
