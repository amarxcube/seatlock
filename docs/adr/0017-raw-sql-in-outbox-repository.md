# ADR-0017: Allow raw SQL in the outbox repository

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** the list of repositories allowed to use raw SQL in [ADR-0005](0005-prisma-with-raw-sql-hot-path.md)

## Context

[ADR-0005](0005-prisma-with-raw-sql-hot-path.md) limits raw SQL to the `holds`, `inventory` and `payments` repositories. The outbox relay ([ADR-0007](0007-background-jobs-bullmq-outbox.md)) reads pending rows with `FOR UPDATE SKIP LOCKED`, so that several workers never pick up the same row. Prisma's query API can't express that.

## Decision

The `outbox` repository may also use raw SQL, under the same rules: tagged templates only, always parameterised, and covered by integration tests against real Postgres. Everything else in the module uses Prisma.

## Alternatives considered

- **One relay at a time, using an advisory lock:** also needs raw SQL, and a stuck relay would block the others.
- **Claiming rows with a conditional Prisma update:** works without locks, but a crash after claiming would leave rows marked as sent when they weren't.

## Consequences

- **Positive:** the relay is safe to run in several workers, as ADR-0007 intended.
- **Negative:** one more place where queries aren't checked against the Prisma schema.
