# Bumpa Product Studio

Embedded Shopify admin app for Bumpa Built: one place to complete, check, preview and approve product content (DTC and wholesale), including large character series such as Pocket Bippits (90 variants).

Built on Shopify's React Router app template, React 19, Polaris web components, App Bridge, Prisma + PostgreSQL, Admin GraphQL **2026-10**.

> **Status:** feature-complete for a development build. Everything was verified in **demo mode** (fixtures + simulated Shopify writes) and against a **read-only** look at the dev shop. Nothing has been installed on, or written to, any Shopify store. See [docs/release-report.md](docs/release-report.md).

## What's in here

| Path | What |
|---|---|
| `app/lib/domain/` | Pure logic: field registry, templates, validation, variant grid ops, readiness, write planner, executor (retry/verify), roles, review, preview signing |
| `app/lib/server/` | Services: catalog index, product save/retry/restore, media upload, review, bulk jobs, webhooks, preview exchange, cache invalidation, live and demo gateways |
| `app/routes/` | Catalog, editor (10 tabs), new draft, review queue, bulk jobs, settings, readiness API, preview exchange, webhooks |
| `extensions/studio-readiness/` | Admin UI extension: product block, product action, variant block |
| `prisma/` | Schema and migrations (Postgres) |
| `scripts/` | `worker.ts`, `provision-definitions.ts`, `perf-demo.ts` |
| `fixtures/devstore.ts` | Typed fixtures from the real dev shop (Pocket Bippits, brands, families) plus 4 synthetic products |
| `tests/` | Unit (domain) and integration (Postgres + demo gateway) tests |
| `docs/` | PRD, discovery, field map, schema dry run, permissions, preview contract, operations, staff guide, release report |

## Requirements

Node 22.12+, PostgreSQL 14+, Shopify CLI (for dev/deploy only).

## Run the demo (no Shopify credentials)

```bash
cp .env.example .env            # keep DEMO_MODE=1 and the placeholder Shopify values
createdb studio_dev             # or point DATABASE_URL at any empty Postgres DB
npm ci
npx prisma migrate deploy
npm run demo                    # builds, then serves on http://localhost:3000/app
```

Every screen shows a **Demo mode** banner, and every save is labelled **Simulated**. The banner has a role switcher, and the editor has demo controls to inject failures (lost response, user error, throttle) and simulate an edit made in Shopify.

## Tests

```bash
createdb studio_test
DATABASE_URL=postgresql://…/studio_test npx prisma migrate deploy
npm test                        # vitest: 66 tests (unit + integration), uses studio_test
npm run typecheck
npm run build
```

Integration tests use real Postgres and the in-memory demo gateway. They are simulated Shopify writes.

## Develop against the dev shop

Needs an app record that can install on `bumpa-redirect-dev.myshopify.com`.

```bash
cp .env.example .env            # set DEMO_MODE=0, STUDIO_BOOTSTRAP_ADMINS=bumpa-redirect-dev.myshopify.com:<your Shopify user id>
npm run config:link             # pick the dev app record; fills client_id in shopify.app.toml
npm run dev                     # shopify app dev: tunnel, install, extensions
npm run provision -- --shop=bumpa-redirect-dev.myshopify.com            # dry run of new definitions
npm run worker                  # in a second terminal
```

Turn on `STUDIO_READ_ONLY=1` first; see [docs/operations.md](docs/operations.md) for the rollout steps.

## Deploy (only after owner approval)

1. Backend: build the Docker image (`Dockerfile`) or run `npm run setup && npm start` on the host, with production env and its own Postgres.
2. Worker: `npm run worker` as a separate long-running process (exactly one).
3. Shopify config and extensions: `npm run deploy` against the matching app config. This is a separate step from the backend deploy.

## Environment

See [.env.example](.env.example). Secrets are never committed. `STOREFRONT_SHARED_SECRET` must match the Next.js side.
