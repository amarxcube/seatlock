import { type Schemas, createApiClient } from '@seatlock/api-client';
import { create } from 'zustand';
import { API_URL } from '../lib/api-url';

type AuthResponse = Schemas['AuthResponse'];
export type User = Schemas['User'];

interface SessionState {
  /** `loading` until the first refresh after a page load has finished. */
  status: 'loading' | 'signed-in' | 'signed-out';
  user: User | null;
}

/** Who is signed in. The access token isn't here, so it can't be rendered or persisted by mistake. */
export const useSession = create<SessionState>()(() => ({ status: 'loading', user: null }));

/** In memory only (ADR-0008): a script injection can't read it from storage. */
let accessToken: string | null = null;

/**
 * For the /auth endpoints: sends and stores the refresh cookie and never triggers a refresh.
 * `fetch` is looked up on each call so tests can replace it.
 */
export const authApi = createApiClient(API_URL, {
  credentials: 'include',
  fetch: (request) => globalThis.fetch(request),
});

export function signedIn(response: AuthResponse): void {
  accessToken = response.accessToken;
  useSession.setState({ status: 'signed-in', user: response.user });
}

export function signedOut(): void {
  accessToken = null;
  useSession.setState({ status: 'signed-out', user: null });
}

let refreshing: Promise<boolean> | null = null;

/**
 * Gets a new access token using the refresh cookie; false if the session is over. Calls made at
 * the same time share one request. Throws if the API can't be reached, which says nothing about
 * the session.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= acrossTabs(async () => {
    const { data, response } = await authApi.POST('/auth/refresh');
    if (data) {
      signedIn(data);
      return true;
    }
    if (response.status !== 401) throw new Error(`Refresh failed: ${response.status}`);
    signedOut();
    return false;
  }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/**
 * Tabs share the refresh cookie. If two refreshed at once, both would send the same token and each
 * would get a different new one, of which the API keeps only one working (ADR-0018). With the lock,
 * the second tab waits and then sends the new cookie.
 */
function acrossTabs<T>(work: () => Promise<T>): Promise<T> {
  // Missing only on insecure origins (plain http other than localhost).
  if (!('locks' in navigator)) return work();
  return navigator.locks.request('seatlock-refresh', work) as Promise<T>;
}

/** Restores the session after a page load. */
export async function restoreSession(): Promise<void> {
  try {
    await refreshSession();
  } catch {
    signedOut();
  }
}

/**
 * Throws if the API didn't confirm it, and stays signed in: the cookie would still work, so showing
 * "signed out" would be wrong. Uses the refresh lock because a refresh that finished afterwards
 * would sign the user in again.
 */
export function signOut(): Promise<void> {
  return acrossTabs(async () => {
    const { response } = await authApi.POST('/auth/logout');
    if (!response.ok) throw new Error(`Logout failed: ${response.status}`);
    signedOut();
  });
}

/** `fetch` with the access token; on TOKEN_EXPIRED it refreshes once and repeats the request. */
export async function sessionFetch(request: Request): Promise<Response> {
  const usedToken = accessToken;
  const retry = request.clone(); // the body can only be read once
  const response = await globalThis.fetch(withToken(request, usedToken));
  if (response.status !== 401 || !usedToken || !(await isExpired(response))) return response;

  // Another request may have refreshed while this one was on its way.
  const renewed = accessToken !== usedToken ? accessToken !== null : await refreshSession();
  return renewed ? globalThis.fetch(withToken(retry, accessToken)) : response;
}

function withToken(request: Request, token: string | null): Request {
  if (token) request.headers.set('Authorization', `Bearer ${token}`);
  return request;
}

async function isExpired(response: Response): Promise<boolean> {
  try {
    const problem = (await response.clone().json()) as { code?: unknown };
    return problem.code === 'TOKEN_EXPIRED';
  } catch {
    return false;
  }
}
