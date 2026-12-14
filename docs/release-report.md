# Release report: development build, 2026-12-14

**Not production-ready.** Access (A01), real Shopify writes, the storefront preview (A15) and browser accessibility checks (A17) are unverified because the app record, hosting and the Next.js repo are not available yet. Production (bumpabuilt.com) was never touched.

## How things were checked

- **Live, read-only:** dev shop `bumpa-redirect-dev.myshopify.com` via the Shopify connector: definitions, metaobjects, Pocket Bippits shape, publications, tags, and one run of Studio's product query. **No writes to any store.**
- **Simulated:** everything else ran against real Postgres plus the in-memory demo gateway, which interprets the same GraphQL mutations Studio sends to Shopify (with 25-metafield limits, digests, no partial variant updates, injected failures).

## Commands run (all passing)

| Command | Result |
|---|---|
| `npm test` (vitest) | 66 of 66 pass: 42 unit, 24 integration (simulated) |
| `npm run typecheck` / `tsc --noEmit` | clean |
| `tsc -p extensions/studio-readiness` | clean against `@shopify/ui-extensions` 2026.10.3 |
| `npm run build` | success |
| Demo server (`react-router-serve`, DEMO_MODE=1) | catalog 200 (126 products indexed), editor 200, media stage endpoint 200 |
| `npm run perf -- --n=1000` (demo) | index rebuild 10.6 s for 1,000 products; catalog page 23 ms; next page 7 ms; view counts 5 ms. No Shopify latency included |
| `npm run worker -- --once` (demo) | completes a pass |
| Provision guard against `bumpabuilt.myshopify.com` | refused, as intended |

## Acceptance results

| ID | Result | Evidence / what is missing |
|---|---|---|
| A01 | **Blocked** | Extension code (product block, action, variant block) and `/api/readiness` written and type-checked. 403 responses carry a recovery path (tested). Needs the app record and an install on the dev shop. |
| A02 | Simulated pass | Two concurrent submissions with one key create one draft; status DRAFT, nothing published. |
| A03 | Simulated pass | Zorbles → Orbix → Zorbles keeps hidden values; irrelevant checks excluded. |
| A04 | Simulated pass | 6 of 90 Pocket Bippits edited, the other 84 and option identities unchanged; reorder persists as display ranks. |
| A05 | Simulated pass | Row-level errors for duplicate SKU (in grid and across shop), invalid price; barcode `00123` keeps its zeros; nothing commits. |
| A06 | Simulated pass (Studio side) | Selection falls back by display order; all sold out disables purchase; explicit URL wins. Storefront behaviour blocked with A15. |
| A07 | Simulated pass | Failed processing never attached and earns no credit; retry creates exactly one file (also after a lost response); detaching a shared photo leaves it on the other product and in Files. |
| A08 | Simulated pass | ≥90 with no blockers can submit; removing safety verification blocks; approving a stale revision fails and returns it for reassessment. |
| A09 | Simulated pass (partial) | DTC/preview payload has no wholesale, case terms, evidence or tokens; users without wholesale access get no wholesale values; unauthorized actions return 403. Inspecting real network traffic in the admin needs A01. |
| A10 | Simulated pass | Native edit after load is shown as a conflict; keep or overwrite is explicit; webhook refetch reassesses review state. |
| A11 | Simulated pass | Partial status is accurate, retry runs only the failed step, a lost response is verified by re-reading instead of resending. |
| A12 | Simulated pass | Duplicate webhook has no second effect; out-of-order ignored; expired, reused, cross-shop, badly signed and stale-timestamp preview codes fail. |
| A13 | Simulated pass | Live product asks for confirmation before any write; review never changes publishing. |
| A14 | Simulated pass | Counts cover the whole index (126 vs page of 50); select-all matches dry-run targets; pages don't overlap. |
| A15 | **Blocked** | Needs the Next.js repo. Studio side of the contract is built and tested ([preview-contract.md](preview-contract.md)). |
| A16 | Simulated pass | Revoking a role mid-job pauses it (`paused_reauth`); cache/preview failures are reported separately from save status. |
| A17 | **Not run** | Grid has keyboard navigation, up/down reorder buttons, discard and preserved filters, but no browser run: Polaris loads from cdn.shopify.com, which this build environment can't reach. |
| A18 | Simulated pass (partial) | Uninstall cancels jobs, removes sessions and preview codes, makes no product writes. Rollback is documented in [operations.md](operations.md) but not rehearsed on a host. |

## Milestones

| | Status |
|---|---|
| M0 discovery, fixtures, field map, schema dry run | Done. Verified read-only against the dev shop; findings appended to discovery and field map. |
| M1 auth, roles, catalog, deep links, native block/action | Built. Live check (edit one headline on a real dev product) blocked on the app record. |
| M2 drafts, 10 tabs, templates, variant grid, media | Built and simulated. |
| M3 review, wholesale controls, bulk jobs, sync | Built and simulated. |
| M4 preview adapter, contract, cache invalidation | Studio side built; Next.js side blocked. |
| M5 perf, a11y, deploy rehearsal, rollback, handoff | Perf (simulated) and handoff docs done; a11y run and deploy rehearsal blocked. |

## Release risks

- Throughput against real Shopify rate limits is unmeasured. The executor backs off on throttling, but a 1,000-product bulk job may take minutes.
- Metaobject webhook subscriptions use a `type:` filter per metaobject type; Shopify CLI will validate this on first deploy.
- The `app:` link scheme in the extensions opens the app at the editor path; confirm on install (A01).
- The wholesale tag vs metafield mismatch (16 products) stays until someone decides which is the source of truth.

## Owner checklist

**Needed to go further (dependencies)**

- [ ] App record in the Dev Dashboard that can install on the dev shop, plus app-development permission for whoever runs `shopify app dev`
- [ ] Hosting for the web app and one worker, and a PostgreSQL database
- [ ] Read access to the Next.js storefront repo (for M4 / A15)
- [ ] Shopify user ID of the first Studio administrator (bootstrap allowlist)
- [ ] Catalogs/Markets permission, only if Studio should ever show B2B price lists (not needed for v1)

**Decisions**

- [ ] Approve the 25 new definitions in [schema-dry-run.md](schema-dry-run.md) and the proposed choice lists ([field-map.md §10](field-map.md))
- [ ] Wholesale exposure: keep `case_quantity`, `wholesale_eligible`, `sales_channel` storefront-public, or restrict them once the storefront stops reading them
- [ ] Wholesale-only source of truth: the tag (today) or `custom.sales_channel` (backfill later)
- [ ] Whether to create `collectible_number` and `rarity`
- [ ] Retention periods in [operations.md](operations.md)
