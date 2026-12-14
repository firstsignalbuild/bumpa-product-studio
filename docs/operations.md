# Operations: rollout, rollback, retention

## Environments

| | Dev | Production |
|---|---|---|
| Shop | bumpa-redirect-dev.myshopify.com | bumpabuilt.com (**not touched until the owner authorizes it**) |
| App config | `shopify.app.toml` linked to the dev app record | separate `shopify.app.production.toml`, separate app record |
| Database | own Postgres | own Postgres |
| Secrets | dev only | separate values |

Scripts refuse any shop matching `bumpabuilt` and any shop not in `STUDIO_ALLOWED_SHOPS`.

## Progressive enablement

1. Deploy backend with `STUDIO_READ_ONLY=1`. Install on the dev shop. Pin the Product Studio block on the product and variant pages (Product → ⋯ → Customize → add the app block).
2. Run `npm run provision -- --shop=…` (dry run). Owner approves the plan. Run again with `--apply`.
3. Grant roles to two pilot users. Turn read-only off. Edit one approved pilot product (Pocket Bippits headline is the M1 check), refresh, verify in Shopify admin.
4. Enable bulk jobs for one catalog manager on ≤ 25 products. Then widen.
5. Production: repeat 1–4 on the production app record only after written approval. Backend deploy and `shopify app deploy` (config + extensions) are separate steps.

## Rollback

1. Turn on read-only (Settings → Read-only, or `STUDIO_READ_ONLY=1`). Writes stop immediately; reads keep working.
2. Pause workers (stop the `npm run worker` process). Queued and running bulk jobs stay where they are.
3. Restore the previous backend build and, if needed, the previous app version in the Dev Dashboard (`shopify app versions list`, then release the prior version).
4. Reconcile Shopify separately: every Studio write is an audited `WriteOperation` with before-values. Use **Restore** per operation (it skips values changed since) or a reviewed bulk job. Never mass-revert without reading current values first.

Product data lives in Shopify and survives uninstall. Uninstall cancels jobs, deletes sessions, preview codes and the sync queue, and writes an audit entry.

## Retention

| Data | Kept | Then |
|---|---|---|
| Audit log, write operations, review events | 2 years | export, then purge |
| Bulk job targets and failure reports | 180 days | purge |
| Webhook dedupe records, used nonces | 30 days | purge |
| Preview codes | until used or 5 minutes | purge daily |
| Catalog index, SKU index | rebuilt nightly by the worker | — |
| After uninstall | operational rows 30 days | purge |

Purge jobs are listed here but not scheduled yet (owner decision on retention periods first).

## Worker

`npm run worker` runs continuously: drains the webhook sync queue, processes confirmed bulk jobs with the shop's offline token, and rebuilds the catalog index once a day. `npm run worker -- --once` does a single pass (cron-friendly). Run exactly one worker per environment.

## Monitoring checklist

- `IndexState.status = failed` or `stale` products older than 1 hour
- `BulkJob.status = paused_reauth`
- `WriteOperation.status in (partial, failed, uncertain)` in the last day
- Webhook intake errors in hosting logs
