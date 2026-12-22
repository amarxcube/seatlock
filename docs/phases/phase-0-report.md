# Phase 0 report — Foundation and walking skeleton

- **PR:** [#4](https://github.com/amarxcube/seatlock/pull/4)
- **Plan:** [phase-0-plan.md](phase-0-plan.md)
- **Staging:** [web](https://seatlock-web-cxw2.onrender.com) · [API health](https://seatlock-api-4vrd.onrender.com/api/v1/health/ready) · [API docs](https://seatlock-api-4vrd.onrender.com/api/docs)
- **Date:** 2026-12-22

## What was built

- Monorepo (pnpm, Turborepo) with shared TypeScript, ESLint and Prettier settings.
- `packages/shared` (constants, enums, error catalog) and `packages/api-client` (typed client generated from `openapi.yaml`).
- API: validated config, JSON logs with request IDs, problem+json errors, health endpoints, API docs, baseline migration.
- Worker with a heartbeat job through BullMQ and Redis.
- Web shell with the design tokens and a page that shows the API's status.
- Local environment, CI pipeline, Docker image, and staging on Render's free plan.

No booking features: those start in Phase 1.

## Acceptance criteria results

| #  | Criterion                                                             | Result        | Evidence                                                                                                                                              |
| -- | --------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1  | Fresh clone runs with install, compose and `pnpm dev`               | Pass          | Fresh clone on Windows with Podman, 2026-12-22; `.env` copied from `.env.example`, as the plan allows                                             |
| 2  | `/health/ready` is 200 locally and on staging, 503 without Postgres | Pass          | `health.int.test.ts`; Postgres stopped and restarted on the fresh clone; staging returns 200                                                        |
| 3  | Stays 200 with `redis: down`                                        | Pass          | `health.int.test.ts`; Redis stopped and restarted on the fresh clone                                                                                |
| 4  | Unknown route is a problem+json 404 with a matching request ID        | Pass          | `http-conventions.int.test.ts`; checked on staging                                                                                                  |
| 5  | API refuses to start with a clear message on bad config               | Pass          | `env.test.ts`                                                                                                                                       |
| 6  | JSON log lines include the request ID                                 | Pass          | `demo-1` found in the fresh clone's log line                                                                                                        |
| 7  | Heartbeat runs every 60 s locally and on staging                      | Pass          | `infrastructure.int.test.ts`; staging logs checked by the owner                                                                                     |
| 8  | Web shows "API: ready" locally and on staging                         | Pass          | Staging page loaded in headless Chrome. Locally, the page and API were each checked over HTTP; the demo below shows them together                     |
| 9  | CI fails on a lint error, type error or failing test                  | Pass          | PR #5, [run 40331166054](https://github.com/amarxcube/seatlock/actions/runs/40331166054)                                                               |
| 10 | CI fails on a stale client or a contract break                        | Pass          | Same run                                                                                                                                              |
| 11 | Baseline migration applies in CI and on staging                       | Pass, changed | CI applies it to a fresh database. On staging it runs when the service starts, not in a pre-deploy step ([ADR-0015](../adr/0015-free-tier-staging.md)) |
| 12 | Required status checks on `main`                                    | Pass          | Both CI jobs are required                                                                                                                             |
| 13 | Web, API and worker live from `render.yaml`; no secrets in the repo | Pass, changed | The worker shares the API's service (ADR-0015). A scan of the files and branch history found no Stripe keys, private keys or Render database URLs     |

## Test summary

| Suite                                              | Tests |
| -------------------------------------------------- | ----- |
| Unit: API                                          | 24    |
| Unit: web                                          | 6     |
| Unit: shared                                       | 2     |
| Integration and contract (real Postgres and Redis) | 20    |

All pass locally and in CI. No coverage threshold applies in this phase; the first is for `holds` in Phase 3a.

## Code review

`/code-review` found nine issues, all fixed in `4fed87a`:

| Issue                                                                       | Fix                                                            |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Web page crashed when a proxy or wrong URL answered with an unexpected body | Shows "unreachable"                                            |
| A trailing slash in `WEB_ORIGIN` silently broke every browser call        | Reduced to the bare origin at startup                          |
| Staging could stay up with a dead API if the worker got stuck shutting down | Killed after 10 seconds                                        |
| Worker hung at startup when Redis was down                                  | Starts anyway, logs a warning and connects later               |
| Heartbeat stopped for good if Redis lost its data                           | Registered again on every reconnect                            |
| Database closed before in-flight requests and jobs finished                 | Closed last                                                    |
| Oversized or unsupported bodies were reported as `VALIDATION_FAILED`      | New codes `PAYLOAD_TOO_LARGE` and `UNSUPPORTED_MEDIA_TYPE` |
| Staging database accepted connections from any address                      | Public access blocked in `render.yaml`                       |
| Any URL containing `/health/` was left out of the access logs             | Only the health endpoints are                                  |

Each fix has a regression test that fails on the old code, except the database access rule, which is configuration. The stuck-shutdown test only proves its fix on Linux, so CI covers it.

## Deviations from the docs

| Change                                                                         | Why                                             | Recorded in                 |
| ------------------------------------------------------------------------------ | ----------------------------------------------- | --------------------------- |
| Staging on free plans; API and worker share one service; migrations at startup | No payment method available for now             | ADR-0015, architecture §10 |
| Contract checked against real responses, not with `oasdiff`                  | `nestjs-zod` doesn't support NestJS 12        | ADR-0014                    |
| NestJS 12 instead of 11, with our own zod validation pipe                      | Current major version at the start of the phase | PR #4                       |
| RustFS instead of MinIO                                                        | MinIO's image was withdrawn                     | Delivery plan change log    |
| Local Postgres on port 5433; rootless Podman                                   | Port conflict and Podman networking on Windows  | Delivery plan change log    |

## Known issues and follow-ups

- **Staging database expires around 2027-01-21.** Recreate or upgrade it before then. Render deletes it 14 days after it expires.
- **Staging sleeps after 15 minutes idle.** Allow about two minutes for the first visit.
- **After the merge:** switch the Render Blueprint from `phase/0-foundation` to `main`.
- **Session affinity:** Render doesn't offer it, so Phase 4 uses the WebSocket transport only.
- **Phase 1 email on staging:** Render's free plan blocks the usual SMTP ports, so the Phase 1 plan needs an alternative.
- **Dependencies:** four moderate `minimatch` advisories remain, in lint and build tools only. The `effect` and `mysql2` overrides in `pnpm-workspace.yaml` can go once Prisma ships patched versions.

## Demo script (≈5 minutes)

**Staging**

1. Open the [web app](https://seatlock-web-cxw2.onrender.com). If it has been idle, wait about two minutes. It shows "API: ready", "Postgres: up" and "Redis: up".
2. Open the [API docs](https://seatlock-api-4vrd.onrender.com/api/docs).
3. Open [a page that doesn&#39;t exist](https://seatlock-api-4vrd.onrender.com/api/v1/nope). The error has `code: NOT_FOUND` and a `requestId`.
4. In Render, open the `seatlock-api` logs and find `Worker heartbeat`, about once a minute.

**Local (optional)**, with Podman running, from the project folder:

1. Copy `.env.example` to `.env`, then run:
   ```bash
   pnpm install
   podman compose up -d
   pnpm --filter @seatlock/api db:deploy
   pnpm dev
   ```
2. Open http://localhost:5173. It shows "API: ready".
3. In a second terminal, run `podman compose stop redis`. Within 15 seconds the page shows "degraded". Run `podman compose start redis` to recover.
4. Run `podman compose stop postgres`. The page shows "down". Run `podman compose start postgres` to recover.

**GitHub:** on [PR #4](https://github.com/amarxcube/seatlock/pull/4), both checks are green and marked as required.

## Sign-off

- [x] Approved by owner — date: 2026-12-22
