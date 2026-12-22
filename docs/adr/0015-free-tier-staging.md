# ADR-0015: Run staging on Render's free plan, with the API and worker in one service

- **Status:** Accepted
- **Date:** 2026-12-22
- **Supersedes:** the staging instance plans and staging worker/migration setup in [ADR-0013](0013-hosting-on-render.md). Render as the host, the Blueprint, and everything about production still stand.

## Context

[ADR-0013](0013-hosting-on-render.md) put staging on paid entry-level instances. The owner wants staging at no cost and without a payment method for now. Render's [free plan](https://render.com/docs/free) (checked 2026-12-22) covers static sites, web services, one Postgres and one Key Value instance per workspace. It has no background workers, and the pre-deploy command needs a paid plan.

Until Phase 4, staging only has to show that the system deploys and works end to end. It holds no data worth keeping.

## Decision

**Staging runs entirely on free plans.**

- The API and worker share one free web service. Its command is `node dist/all-in-one.js`, which:
  1. applies migrations (`prisma migrate deploy`) and stops if they fail
  2. starts `main.js` and `worker.js` as two separate processes
  3. stops both if either exits, so Render restarts the service and a dead worker can't go unnoticed
- `main.ts` and `worker.ts` don't change and stay independent. Production still runs them as separate paid services, with migrations in the pre-deploy command.

**Revisit before Phase 4 (realtime), and at the latest before Phase 5 (payments).** Going back to ADR-0013's setup only means changing `render.yaml`.

**Session affinity (open question in ADR-0013):** Render doesn't offer it. Each WebSocket connection goes to [a random instance](https://render.com/docs/websocket). The Socket.IO client will therefore use the WebSocket transport only, as [ADR-0006](0006-realtime-socketio-redis-adapter.md) allows.

## Alternatives considered

- **Paid entry-level plans (ADR-0013):** no sleeping and the same shape as production, but a monthly cost for an environment that is rarely used this early.
- **No staging until later:** free, but deployment problems would surface late, and phase reviews would have no real environment.
- **Worker modules inside the API process:** uses less memory, but API code would differ between staging and production, and a worker crash would look like an API crash.

## Consequences

- **Positive:** no cost; the same Docker image and entry points as production.
- **Negative:**
  - The service sleeps after 15 minutes without inbound traffic. The next request has to wait for Render to wake it (about a minute) and for our own startup (about another minute when tested locally with 0.1 CPU and 512 MB), and background jobs pause meanwhile. Booking correctness isn't affected, because hold expiry is computed and never depends on the sweeper ([ADR-0004](0004-seat-hold-concurrency.md)).
  - The database expires 30 days after creation and is deleted 14 days later unless upgraded. It has to be recreated and re-seeded.
  - Key Value loses its data on restart.
  - Outbound SMTP ports 25, 465 and 587 are blocked, so Phase 1 needs another way to send email from staging, such as a provider's HTTP API.
  - Staging no longer proves the pre-deploy migration step or a separate worker service. Both must be checked when production is set up (Phase 7).
  - The API and worker share 512 MB of memory.
