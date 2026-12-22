import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import {
  refreshSession,
  restoreSession,
  signOut,
  signedIn,
  signedOut,
  useSession,
} from './session';

const user = {
  id: '01940000-0000-7000-8000-000000000001',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'customer' as const,
  status: 'active' as const,
  createdAt: '2026-12-22T00:00:00.000Z',
};
const session = (accessToken: string) => ({ accessToken, expiresIn: 900, user });
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** An API where only `validToken` works and a refresh hands out the next one. */
function fakeApi({ refreshStatus = 200 } = {}) {
  let validToken = 'token-2';
  const calls: string[] = [];
  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (request: Request) => {
    const path = new URL(request.url).pathname.replace('/api/v1', '');
    calls.push(`${request.method} ${path}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (path === '/auth/logout') return new Response(null, { status: 204 });
    if (path === '/auth/refresh') {
      await new Promise((resolve) => setTimeout(resolve, 10));
      if (refreshStatus !== 200) return json(refreshStatus, { code: 'REFRESH_INVALID' });
      return json(200, session(validToken));
    }
    bodies.push(await request.text());
    return request.headers.get('Authorization') === `Bearer ${validToken}`
      ? json(200, user)
      : json(401, { code: 'TOKEN_EXPIRED' });
  });
  return {
    refreshes: () => calls.filter((call) => call === 'POST /auth/refresh').length,
    calls,
    bodies,
    expire: () => (validToken = 'token-3'),
  };
}

describe('session', () => {
  beforeEach(() => signedIn(session('token-1')));
  afterEach(() => {
    vi.unstubAllGlobals();
    signedOut();
  });

  it('refreshes once for many requests with an expired token (criterion 6)', async () => {
    const server = fakeApi();
    const results = await Promise.all(Array.from({ length: 8 }, () => api.GET('/me')));
    expect(results.map((result) => result.response.status)).toEqual(Array(8).fill(200));
    expect(server.refreshes()).toBe(1);

    server.expire();
    await api.GET('/me');
    expect(server.refreshes()).toBe(2);
  });

  it('repeats the request with its body after refreshing', async () => {
    const server = fakeApi();
    const { data } = await api.PATCH('/me', { body: { name: 'Ada' } });
    expect(data).toEqual(user);
    expect(server.bodies).toEqual(['{"name":"Ada"}', '{"name":"Ada"}']);
  });

  it('signs out when the refresh token is no longer valid', async () => {
    const server = fakeApi({ refreshStatus: 401 });
    const { response } = await api.GET('/me');
    expect(response.status).toBe(401);
    expect(useSession.getState()).toEqual({ status: 'signed-out', user: null });
    expect(server.calls).toEqual(['GET /me', 'POST /auth/refresh']);
  });

  it('stays signed in when the API is only unavailable', async () => {
    fakeApi({ refreshStatus: 503 });
    await expect(refreshSession()).rejects.toThrow();
    expect(useSession.getState().status).toBe('signed-in');
  });

  it('takes a lock shared by all tabs before refreshing', async () => {
    fakeApi();
    const request = vi.fn((_name: string, work: () => Promise<unknown>) => work());
    vi.stubGlobal('navigator', { locks: { request } });
    await refreshSession();
    expect(request).toHaveBeenCalledExactlyOnceWith('seatlock-refresh', expect.any(Function));
  });

  it('stays signed out when a refresh was in progress at log out', async () => {
    fakeApi();
    let last: Promise<unknown> = Promise.resolve();
    const request = (_name: string, work: () => Promise<unknown>) => (last = last.then(work, work));
    vi.stubGlobal('navigator', { locks: { request } });
    await Promise.all([refreshSession(), signOut()]);
    expect(useSession.getState().status).toBe('signed-out');
  });

  it('restores the session after a page load, or settles on signed out', async () => {
    useSession.setState({ status: 'loading', user: null });
    fakeApi();
    await restoreSession();
    expect(useSession.getState()).toEqual({ status: 'signed-in', user });

    useSession.setState({ status: 'loading', user: null });
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await restoreSession();
    expect(useSession.getState().status).toBe('signed-out');
  });

  it('never writes the access token to browser storage', () => {
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('token-1');
  });
});
