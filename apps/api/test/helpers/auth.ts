import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { randomIp } from './app.js';

export const PASSWORD = 'a perfectly fine passphrase';

export const newEmail = () => `user-${randomUUID()}@example.com`;

/** POSTs to /auth/* as a new client address, optionally with a refresh cookie. */
export function postAuth(
  app: INestApplication,
  path: string,
  body?: object,
  { cookie, ip = randomIp() }: { cookie?: string; ip?: string } = {},
) {
  const req = request(app.getHttpServer()).post(`/api/v1/auth/${path}`).set('X-Forwarded-For', ip);
  if (cookie) void req.set('Cookie', `sl_refresh=${cookie}`);
  return req.send(body);
}

export async function register(app: INestApplication, email = newEmail()) {
  const res = await postAuth(app, 'register', { email, password: PASSWORD, name: 'Test User' });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${res.text}`);
  return {
    id: res.body.user.id as string,
    email,
    accessToken: res.body.accessToken as string,
    refreshToken: refreshCookie(res),
  };
}

export function setCookie(res: Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  return header?.find((cookie) => cookie.startsWith('sl_refresh=')) ?? '';
}

export function refreshCookie(res: Response): string {
  return /^sl_refresh=([^;]*)/.exec(setCookie(res))?.[1] ?? '';
}
