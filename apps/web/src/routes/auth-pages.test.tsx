import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GuestOnly, RequireUser } from '../session/guards';
import { safeReturnTo } from '../session/return-to';
import { type User, signedIn, signedOut, useSession } from '../session/session';
import { Component as ForgotPassword } from './forgot-password';
import { Component as Login } from './login';
import { Component as Register } from './register';
import { Component as ResetPassword } from './reset-password';
import { RootLayout } from './root-layout';

const user: User = {
  id: '01940000-0000-7000-8000-000000000001',
  email: 'ada@example.com',
  name: 'Ada',
  role: 'customer',
  status: 'active',
  createdAt: '2026-12-22T00:00:00.000Z',
};
const session = (overrides: Partial<User> = {}) => ({
  accessToken: 'token',
  expiresIn: 900,
  user: { ...user, ...overrides },
});

let requests: { path: string; body: unknown }[];

function respond(status: number, body?: unknown, headers: Record<string, string> = {}) {
  vi.stubGlobal('fetch', async (request: Request) => {
    const text = await request.text();
    requests.push({ path: new URL(request.url).pathname, body: text ? JSON.parse(text) : null });
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });
  });
}

function open(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <RootLayout />,
        children: [
          { index: true, element: <p>Home page</p> },
          {
            element: <GuestOnly />,
            children: [
              { path: 'login', element: <Login /> },
              { path: 'register', element: <Register /> },
            ],
          },
          { path: 'forgot-password', element: <ForgotPassword /> },
          { path: 'reset-password', element: <ResetPassword /> },
          {
            element: <RequireUser />,
            children: [{ path: 'me/tickets', element: <p>My tickets</p> }],
          },
          {
            element: <RequireUser roles={['organizer', 'admin']} />,
            children: [{ path: 'organizer', element: <p>Dashboard</p> }],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('sign-in pages', () => {
  beforeEach(() => {
    requests = [];
    signedOut();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('logs in and returns to the page that asked for it', async () => {
    respond(200, session());
    open('/me/tickets');
    await type('Email', user.email);
    await type('Password', 'a password');
    await press('Log in');
    expect(await screen.findByText('My tickets')).toBeInTheDocument();
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(requests).toEqual([
      { path: '/api/v1/auth/login', body: { email: user.email, password: 'a password' } },
    ]);
  });

  it.each([
    [401, { code: 'INVALID_CREDENTIALS' }, {}, 'The email or password is incorrect.'],
    [403, { code: 'ACCOUNT_DISABLED' }, {}, 'This account has been disabled.'],
    [429, { code: 'RATE_LIMITED' }, { 'Retry-After': '42' }, /Try again in 42 seconds/],
    [429, { code: 'RATE_LIMITED' }, { 'Retry-After': '600' }, /Try again in 10 minutes/],
    [500, { code: 'INTERNAL' }, {}, /Something went wrong/],
  ])('explains a failed login (%i %o)', async (status, body, headers, message) => {
    respond(status, body, headers as Record<string, string>);
    open('/login');
    await type('Email', user.email);
    await type('Password', 'a password');
    await press('Log in');
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('checks the shared rules before sending anything', async () => {
    respond(500);
    open('/register');
    await type('Email', 'not-an-email');
    await type('Password', 'short');
    await press('Create account');
    expect(await screen.findByText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(
      'Use at least 10 characters',
    );
    expect(requests).toEqual([]);
  });

  it("shows the API's field errors next to the field", async () => {
    respond(400, {
      code: 'VALIDATION_FAILED',
      errors: [{ path: 'password', message: 'Too common' }],
    });
    open('/register');
    await type('Name', 'Ada');
    await type('Email', user.email);
    await type('Password', 'password123');
    await press('Create account');
    expect(await screen.findByText('Too common')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInvalid();
  });

  it('gives the same answer to a reset request whether or not the account exists', async () => {
    respond(202);
    open('/forgot-password');
    await type('Email', user.email);
    await press('Send reset link');
    expect(await screen.findByRole('status')).toHaveTextContent(
      /^If ada@example.com has an account/,
    );
  });

  it('sets a new password with the token from the link', async () => {
    signedIn(session());
    respond(204);
    open('/reset-password#token=abc');
    await type('New password', 'a better passphrase');
    await press('Change password');
    expect(await screen.findByText(/Your password has been changed/)).toBeInTheDocument();
    expect(requests[0]?.body).toEqual({ token: 'abc', password: 'a better passphrase' });
    expect(useSession.getState().status).toBe('signed-out');
  });

  it('offers a new link when the old one is missing or rejected', async () => {
    respond(401, { code: 'RESET_TOKEN_INVALID' });
    const router = open('/reset-password#token=used');
    await type('New password', 'a better passphrase');
    await press('Change password');
    expect(await screen.findByText('Request a new link')).toBeInTheDocument();

    // A newer link opened in the same tab changes only the hash.
    await act(() => router.navigate('/reset-password#token=newer'));
    expect(screen.getByLabelText('New password')).toBeInTheDocument();
  });
});

describe('route guards', () => {
  beforeEach(() => respond(204));
  afterEach(() => {
    vi.unstubAllGlobals();
    signedOut();
  });

  it('waits for the session check instead of flashing the login page', () => {
    useSession.setState({ status: 'loading', user: null });
    const router = open('/me/tickets');
    expect(screen.getByText('Checking your session…')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/me/tickets');
  });

  it.each([
    ['customer', "You don't have access to this page"],
    ['organizer', 'Dashboard'],
    ['admin', 'Dashboard'],
  ] as const)('shows a %s "%s" on an organizer page', async (role, text) => {
    signedIn(session({ role }));
    open('/organizer');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('logs out from the header and leaves protected pages', async () => {
    signedIn(session());
    const router = open('/me/tickets');
    await press('Log out');
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(router.state.location.search).toBe('?returnTo=%2Fme%2Ftickets');
  });

  it('says so when logging out fails, and stays logged in', async () => {
    respond(503, { code: 'INTERNAL' });
    signedIn(session());
    open('/');
    await press('Log out');
    expect(await screen.findByRole('alert')).toHaveTextContent(/still logged in/);
    expect(useSession.getState().status).toBe('signed-in');
  });

  it.each([
    ['/me/tickets?tab=past#x', '/me/tickets?tab=past#x'],
    [null, '/'],
    ['https://evil.example/x', '/'],
    ['//evil.example', '/'],
    ['//', '/'],
    ['/.//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/\t/evil.example', '/'],
    ['javascript:alert(1)', '/'],
  ])('returns to %j as %s', (value, expected) => {
    expect(safeReturnTo(value)).toBe(expected);
  });
});
