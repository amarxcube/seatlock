# Phase 1 report — Auth and users

- **PR:** not opened yet, branch `phase/1-auth`
- **Plan:** [phase-1-plan.md](phase-1-plan.md)
- **Staging:** not deployed yet (see [Before staging](#before-staging))
- **Date:** 2026-12-22

## What was built

- Register, log in, stay logged in, log out and reset a forgotten password, in the API and the web app.
- `GET /me` and `PATCH /me`.
- Rotating refresh tokens with reuse detection, role checks, and rate limits on the `/auth` endpoints.
- Outbox relay, and a password-reset email sent by the worker.
- Daily clean-up of old tokens and outbox rows; a seed script for test accounts.

## Acceptance criteria results

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Reusing a rotated token revokes the family | Pass, changed | Applies 10 seconds after it was replaced (ADR-0018). `auth.int.test.ts` |
| 2 | Two simultaneous refreshes never both succeed | Pass, changed | With ADR-0018 they may all succeed, but only one of the new tokens keeps working. `auth.int.test.ts`, 10 parallel requests |
| 3 | Same answer for known and unknown emails | Pass | `auth.int.test.ts`, `password-reset.int.test.ts`. Median login time locally: 17 ms known, 18 ms unknown |
| 4 | A disabled user can't log in or refresh | Pass | `auth.int.test.ts` |
| 5 | Each role reaches only its own endpoints | Pass | Role matrix in `auth.int.test.ts` |
| 6 | Parallel requests trigger one refresh | Pass | `session.test.ts`. In Chrome, 5 tabs reloaded together stayed logged in |
| 7 | Reset email arrives, sent by the worker | Pass | `password-reset.int.test.ts` |
| 8 | Reset email survives a Redis outage | Pass | `password-reset.int.test.ts` |
| 9 | Reset link works once, expires, ends all sessions | Pass | `password-reset.int.test.ts` |
| 10 | Sixth login in a minute gets `429` | Pass | `auth.int.test.ts` |
| 11 | No secrets in logs, outbox or jobs | Pass | `password-reset.int.test.ts` |
| 12 | The flow works on staging | **Open** | Passed in Chrome against the production image on a local machine; staging still to do |
| 13 | Review findings resolved or accepted | **Open** | Security review: done. Code review: one point open, below |

## Test summary

| Suite | Tests |
|---|---|
| Unit: API | 29 |
| Unit and component: web | 40 |
| Unit: shared | 9 |
| Integration and contract (real Postgres, Redis and Mailpit) | 68 |

All pass locally. CI hasn't run on this branch yet.

## Code review

`/code-review` found ten issues. Nine are fixed:

| Issue | Fix |
|---|---|
| A login with the old password, made during a reset, could keep a session afterwards | Login locks the account and checks the password is unchanged before creating the session |
| Someone who registered a test address before seeding could stay logged in to it, even as admin | Their sessions are revoked in the same transaction as the takeover |
| Log out looked successful when the API hadn't confirmed it | Stays logged in and says so |
| A refresh finishing after log out logged the user back in on screen | Log out waits for it |
| Daily token clean-up would slow down badly as the table grows | Index on `refresh_tokens.replaced_by` |
| A malformed `returnTo` broke the page after logging in | Goes to the home page |
| A new reset link was refused in a tab that had rejected an older one | The page checks the current link |
| Reloading twice quickly logged the user out | A just-replaced token is accepted for 10 more seconds (ADR-0018, owner's decision) |
| A user-chosen name could put an attacker's text in a genuine email | The email no longer includes the name |

The login, reload, log out, `returnTo` and reset-link fixes have tests that fail on the old code. The seed takeover is tested, but not its race; the index and the email change have no such test.

One is open:

- **Rate limits on staging may treat all visitors as one.** The right `TRUST_PROXY_HOPS` can only be measured on staging. It starts at 1, the safe side: limits may be too strict, but nobody can fake an address.

## Security review

`/security-review` found no high or medium vulnerabilities. It read the code but didn't run it. The 10-second grace period came later and was reviewed separately, below. It also noted two smaller points:

- **Fixed:** the `returnTo` check let `/.//evil.example` through as `//evil.example`. The router already blocked it, so it couldn't be used. The check now refuses it, with a test.
- **For Phase 5:** another website could submit our login form and log a visitor in to the attacker's account. An account holds only a name today, but this should be closed before checkout, for example by accepting only JSON on `/auth`.

The review of the grace period found one medium issue, now fixed:

- **A stolen session could survive a logout or password reset** if the thief sent several refreshes at the same moment. A new test reproduced it in 10 of 25 resets and 1 of 25 logouts. Everything that changes a user's sessions now locks the user's row first, and the same test finds no survivors. The reviewer hasn't looked at the fix itself.

While fixing it, we found that using two different reset links for one user at the same moment could fail with a server error. That is fixed too, with a test.

## Deviations from the docs

| Change | Why | Recorded in |
|---|---|---|
| Staging web app reaches the API through its own address | The login cookie isn't sent between two `onrender.com` addresses | ADR-0016 |
| Raw SQL in the outbox repository | The relay needs `FOR UPDATE SKIP LOCKED` | ADR-0017 |
| A just-replaced refresh token works for 10 more seconds | Quick reloads logged users out | ADR-0018 |
| Rate limits in memory, with our own small limiter instead of `@nestjs/throttler` | One instance on staging; Redis storage comes in Phase 7 | Architecture §5 |

## Before staging

The new version won't start without these two values, and Render doesn't ask for them on an existing service. Until they are set, the current version keeps running.

1. Create a free [Mailtrap](https://mailtrap.io) account and open its sandbox inbox.
2. In Render, open `seatlock-api` → Environment and add:
   - `SMTP_URL`: `smtp://USERNAME:PASSWORD@HOST:PORT`, from the inbox's SMTP settings. Don't use port 25, 465 or 587; Render's free plan blocks them.
   - `SEED_PASSWORD`: a password you choose for the test accounts, at least 10 characters.

After the deploy: measure the proxy count and login time, then run the demo.

## Known issues and follow-ups

- **Staging database expires around 2027-01-21.**
- **The API's address is written into `render.yaml`.** Update it if the service is recreated.
- **Login from another website** should be blocked before Phase 5 (see the security review).
- **Other open tabs** keep working for up to 15 minutes after logging out in one tab (accepted in ADR-0008).

## Demo script (≈5 minutes)

On staging, or locally at http://localhost:5173 after `pnpm --filter @seatlock/api db:seed` and `pnpm dev`:

1. Choose **Sign up**. Try the password `password123`: it is refused as too common. Use a better one; your name appears at the top.
2. Reload the page. You are still logged in.
3. Log out, then choose **Forgot your password?** and enter your email.
4. Open the email (Mailtrap on staging, http://localhost:8025 locally) and follow the link. Set a new password.
5. Log in with the old password: refused. Log in with the new one: works.
6. Open the link from the email again and submit a password: "This link no longer works".
7. Log out, then log in as `admin@seatlock.dev`. The header shows `(admin)`.
8. Log out and enter a wrong password six times within a minute. The sixth says how long to wait.

## Sign-off

- [ ] Approved by owner — date:
