# Bumpa Product Studio

Product requirements for Claude Code · Bumpa Built, LLC · v1.1 · December 13, 2026 · corrected against the dev store (see `docs/discovery.md` and `docs/field-map.md`)

**Outcome:** A merchandiser can open a Shopify product, find the specific information blocking launch, fix it across every variant (Pocket Bippits has 90 today), preview the result on Bumpa’s Next.js storefront and submit the product for review without leaving Shopify Admin to edit raw fields.

## Changes in v1.1

1. Field names now match the development store. The proposed `bumpa` namespace is dropped in favor of the existing `custom` definitions.
2. The acceptance fixture is the real 90-variant Pocket Bippits product, not a 25-variant one.
3. Brand hierarchy and family-level defaults with inheritance are added to section 5.
4. Safety scoring applies to the Toys division only, and scoring uses inherited values.
5. Milestone M0's discovery notes and field map are supplied as `docs/discovery.md` and `docs/field-map.md`. Verify them, then extend them. Do not start them over.

## 1. Instructions for Claude Code


Implement this as a working, custom-distributed Shopify app for Bumpa Built. Start with the discovery checklist below, then deliver the milestones in order. Build working vertical slices with real persistence. A static dashboard is insufficient. Use the acceptance cases as the release checklist.

1. Inspect repository instructions, existing Shopify app configuration, package manager, schema definitions, storefront queries, B2B consumers and test conventions where available. Keep the existing storefront operational. Prefer a separate app repository or an isolated package if an established monorepo exists.
2. Record the installed API version, granted scopes, dev shop identifier, relevant feature availability, existing data owners and missing dependencies in docs/discovery.md. Never print tokens. Inspect only an authorized development shop. Use read-only discovery before any schema change.
3. Start from the supplied docs/field-map.md and complete it, mapping each logical field to owner, namespace/key, type, validations, access, source, consuming component and migration status. Report conflicts. Reuse compatible fields. Do not create a second brand, warning, series or gallery field because its current name differs.
4. If access is missing, continue with typed fixtures, contract tests and a clearly labeled demo mode. Disable live writes in demo mode. Document exactly which tests require a development store or Next.js access. Never report simulated tests as live results.
5. Deliver code, tests, documentation and evidence after each milestone. Continue through independent work. Stop before production installation, production writes, destructive migrations or changing live publication. List the exact release actions for the owner.

**Proposed defaults:** The validation policies, scoring weights and roles below are design decisions for review. The development store schema was read on 2026-12-13 and the field names in section 5 reflect it. The storefront source code, the production store and production permissions have not been verified. Do not infer product claims, warnings, wholesale terms or legal approvals.

## 2. Scope and operating model


Shopify owns products, options, variants, inventory, media, prices and shared content. Product Studio is an embedded editing and review surface. The Next.js DTC site and retailer portal consume approved fields through their respective authorized data paths. No duplicate product master.

| User | Primary job | Access ceiling |
|---|---|---|
| Viewer | Find issues, inspect products and public previews | Read permitted fields only |
| Merchandiser | Create drafts, edit content, organize media and submit | No approval, pricing or private wholesale access by default |
| Catalog manager | Edit SKUs and base prices, run bulk operations, correct exceptions | No role administration |
| Wholesale editor | Maintain case packs and partner resources | Explicit partner access required |
| Reviewer | Review source-backed information and approve a revision per channel | Cannot bypass required checks |
| Administrator | Assign capabilities, manage templates and integrations | Subject to Shopify permissions and environment restrictions |

Allow combined roles. Verify both the current Shopify user's access and Studio capabilities on every server action, including preview, file access and batch operations. Deny unassigned privileges. Bootstrap the first admin through a deployment-controlled shop/user allowlist. Log role changes.

**V1 boundaries:** Keep inventory adjustments, option restructuring, variant deletion, tax configuration, channel publication and B2B price lists in Shopify’s native workflows. Provide contextual links. Defer generative copywriting, retailer onboarding, orders and storefront redesign. Do not inject CSS or scripts into native Shopify screens.

**Critical behavior:** Saving changes to an already published product may change the live storefront immediately. Studio review does not stage those edits or prevent native publishing. Show a persistent live-product notice and a before/after confirmation for affected saves, including batches. Unsaved edits remain local. If publication state is unknown, treat the product as potentially live. Never imply approval controls all Shopify edits.

## 3. Navigation and interaction design


Use Shopify’s embedded app shell, App Bridge and Polaris web components with familiar Shopify spacing, typography, focus, banners, dialogs and save/discard controls. Use actual product thumbnails and restrained brand accents. Prioritize scanned information and fast keyboard editing.

| Surface | Required behavior |
|---|---|
| Apps → Bumpa Product Studio | Catalog, Review queue, Bulk jobs and Settings. Restore filters and scroll position on return. |
| Native product details | Add a merchant-pinnable block via admin.product-details.block.render with channel status, top three issues, last checked time and Open Studio. Pass the Shopify product GID. |
| Native product action | Use admin.product-details.action.render for a short readiness review with a link to the affected editor. |
| Native variant details | Use admin.product-variant-details.block.render to open the exact selected variant in Studio. Ensure direct app navigation works without installed blocks. |
| Product editor | Breadcrumb, thumbnail, title, Shopify status, independent DTC and wholesale review states, Preview and Open in Shopify. Preserve edits across tabs. |
| Review queue | Filter by channel, brand and status. Show submitter, revision, changed fields, blockers and reviewer comments. |

Use a wide main form and a compact right column for readiness, missing tasks and preview. At narrow widths, stack the summary and use a row editor for variants. Keep product/variant identity visible while scrolling. Support keyboard-only operation, labeled controls, visible focus, text status alongside color and move-up/down alternatives to dragging. Warn before abandoning changes. Include loading, no results, disconnected, permission denied, partial failure and retry states.

## 4. Catalog and product editing


### FR-01 · Catalog

Search title, handle, SKU and barcode. Support brand, product status, collection, channel eligibility, readiness and last updated filters. Use cursor pagination, 50 rows by default. Each row shows thumbnail, product, brand, variant count, required media completion, first issue, channel state and timestamp. Distinguish Shopify Draft/Active/Archived from Studio review. Offer saved views for Missing photos, Missing content, Variant issues, Wholesale incomplete, Ready for review and Recently updated.

Compute filtered counts across the indexed catalog, never just the current page. Show last sync time and an indexing state until complete. Keep stale or unknown products out of Ready. Make issue counts clickable. Offer separate selection for this page and all matching results with an explicit count and frozen target list.

### FR-02 · Create and edit

Create a Shopify draft from title and product family. Check for possible duplicates and let the user inspect matches. On success open the returned product ID. Use native Shopify for initial option and variant creation, then refresh the grid. Retain form input after validation failures. Never infer a handle change from a title edit.

| Tab | Editor requirements |
|---|---|
| Overview | Title, rich description, controlled brand/family, product type, Shopify category, vendor and collection membership. Label automated collections read-only. |
| Merchandising | Headline, short pitch, ordered benefits, badge, interaction, card color, swatch or character picker, featured placement and primary variant. Show how each feeds the site. |
| Media | Role-based drop zones, Shopify file picker, processing status, alt text, gallery order, variant assignments and mobile crop preview. |
| Variants | Editable grid, image and character cards, series grouping, selection summary, validation and reorder. See FR-03. |
| Details | Dimensions with units, materials, included items and brand-specific fields. Keep marketing dimensions separate from shipping weight. |
| Safety & care | Approved age grading, applicable warnings, care text, source reference, reviewer and verification date. Separate internal evidence from public copy. |
| Cross-selling | Ordered compatible accessories, complementary items and related series. Search by SKU or title. Reject self-links and duplicate IDs. Flag unavailable references. |
| Wholesale | Channel eligibility, units per case, inner pack, display type, dimensions, sell sheet, merchandising instructions, advertising assets and training links. |
| SEO | Native SEO title and description, read-only URL and search snippet preview. Surface suggested lengths as guidance. |
| Preview | Mobile and desktop page, collection card and selected variant. Clearly label saved, unsaved or public data. See FR-07. |

### FR-03 · Variant workspace

The primary acceptance fixture is the Pocket Bippits product in the dev store, which has 90 variants (Bitty Bippits has 81). All must be reachable without opening each Shopify variant page. Do not hardcode any maximum. The grid must stay usable at 150 variants.

- Pin image, character/option label and SKU. Show series, base price in shop currency, barcode, availability, gallery count, display rank, sold-out treatment and errors. Keep inventory read-only with a native location link. Preserve leading zeros on barcodes and decimal precision on prices.
- Allow inline edits, spreadsheet-style paste with a preflight diff, keyboard traversal, select by series, fill selected rows and undo unsaved changes. Expose pricing only to authorized users. Never change compare-at prices or B2B lists through a base-price edit.
- Drag cards or use accessible controls to reorder. Persist storefront display order independently of native options. Disable ambiguous reorder during filtered views. Identify rows by Shopify GID even after sorting or renaming.
- Permit exactly one preferred variant belonging to the product. If unavailable, select the first eligible available variant in display order. If all are unavailable, show the sold-out state and disable purchase. Honor an explicit valid variant URL even when sold out.
- Detect duplicate nonempty SKUs within the grid and across the shop using normalized comparisons. Exclude the same variant ID. Recheck before commit. Report the conflicting product and row. Mark unverifiable checks pending.
- Support a primary image plus ordered supplemental media for each variant. Selecting a character in preview updates its gallery, price and availability together. Verify the destination uses the selected variant ID for add-to-cart in development.

**Worked example:** Filter to Ocean, select six rows, assign one series reference, then fix two missing thumbnails independently. The confirmation lists six changed variants and all affected fields. After refresh, every other variant remains unchanged. Series is the existing variant field `custom.category`. Series grouping must never create new Shopify options.

### FR-04 · Conditional templates

| Family | Suggested inputs | Storefront behavior |
|---|---|---|
| Zorbles | Texture, squish/stretch descriptors, colorway, size, compatible pods, demonstration | Swatches, interaction clip, compatible add-ons |
| Orbix | Spin style, colorway, size, usage instructions, motion clip | Swatches and motion demonstration |
| Bippits | Character, series, collectible number, optional rarity, attachment compatibility | Grouped character picker with individual availability |
| Accessories / other | Compatible items, attachment style, dimensions, included items | Standard gallery and compatibility links |

The template comes from the product's family record, so every product in a family uses the same one. Drive fields from a versioned configuration of owner, type, visibility, help text, required conditions and audience. Brand and Shopify taxonomy are independent. Switching templates shows a diff, preserves hidden data and excludes irrelevant fields from scoring. Unknown families use a general template and show a mapping task. Never invent rarity or performance claims.

### FR-05 · Media

Assign hero, alternate angle, in-use, lifestyle, scale, demo, packaging and retail display roles. Require hero and alternate for DTC by default. Require a thumbnail for each selectable character. Make packaging and display requirements configurable by wholesale program. Show optional gaps separately. Count only successfully processed files.

Support upload progress, retry, duplicate warnings, replacement, per-placement ordering and accessible alt text. Reuse existing Shopify files. A role assignment must not reorder the native gallery unless explicitly requested. Removing a placement only detaches that reference. Never delete a shared file. Warn before modifying shared alt text. Keep restricted documents in authenticated storage with expiring access links.

### FR-06 · Wholesale

Allow a DTC-only product, wholesale-only product or both. For wholesale, validate a positive integer case pack, require inner pack to divide case pack when specified, and capture display format and retailer assets. Distinguish units, cases and display quantities in labels. Provide a retailer-facing preview for authorized staff. Use existing Shopify catalogs or approved B2B services for pricing. If unavailable, show an integration status and native link. Never substitute DTC price for a negotiated price.

### FR-07 · Preview contract

Provide a companion Next.js integration specification and, when the storefront repository is available and authorized, implement it in an isolated development branch. The Studio backend creates an opaque single-use preview code bound to shop, product, variant, channel and user. Expire within five minutes. Exchange server-to-server for a short-lived preview session. Allowlist exact origins, reject replay, use private no-store responses and exclude indexing and analytics.

Use the actual storefront components with a normalized draft payload for unsaved edits and Shopify drafts. Never expose an Admin token or private partner fields to a public client. Open a new authenticated tab if embedding is blocked. Provide 390 px and 1440 px views. If the integration is absent, label the fallback “Studio approximation” and only offer a public link for a verified published product. A fallback does not pass the live integration test.

## 5. Data contract and persistence


Use the existing merchant-owned definitions in the `custom` namespace. Do not create a `bumpa` namespace. `docs/field-map.md` is the authority for every field, its type, its current fill and whether it is reused or new. Use native title, descriptionHtml, handle, SEO, vendor, category, product status, media, options, SKUs, barcodes, prices and inventory wherever available. Preserve existing vendor semantics and leave product tags alone, because they drive the automated collections.

### Hierarchy

Division, then brand, then sub-brand, then family, then product, then variant. Brand, division and family are metaobject references on the product. A sub-brand is a brand record whose `parent_brand` points to its parent (Bippits under Bumpa Built), so no separate sub-brand field exists. Values shared by a whole family are stored once on the family record and inherited; a product value overrides the family default. Show which one is in effect.

| Spec v1.0 name | Use instead | Status |
|---|---|---|
| family (text) | `custom.product_family` (reference, 243 of 243 set) | Reuse |
| brand | `custom.brand` (reference); sub-brand via `brand.parent_brand` | Reuse |
| headline | `custom.tagline` | Reuse |
| series (variant reference) | `custom.category` (variant text choices, read by the storefront today) | Reuse, keep type |
| character | Native option value | Native |
| variant_order (reference list) | `custom.display_rank` (variant integer) | New |
| materials (text list) | `custom.material` (single reference) | Reuse, keep type |
| age_label | `custom.recommended_age` | Reuse |
| warnings (reference list) | Five existing hazard booleans plus `custom.safety_warning` text, written only from approved entries | Reuse, phased |
| wholesale_enabled | `custom.wholesale_eligible` and `custom.sales_channel` | Reuse |
| case_pack | `custom.case_quantity` | Reuse |
| short_pitch, benefits, badge, interaction, featured, preferred_variant, gallery, demo, media_placements, included_items, dimensions, care, inner_pack, display_type | New `custom` definitions listed in the field map | New, needs approval |
| review decisions, evidence, audit, jobs, roles | App database | Internal |

Never read or write `custom.variant_group`. It duplicates `custom.category` and is being retired. The existing wholesale fields are currently storefront public read; treat that as an open decision recorded in the field map, and keep pricing and partner documents restricted regardless.

“Public” means eligible for explicit storefront allowlisting. Check definition access and referenced metaobject access end to end. Keep private materials out of public metafields, public file URLs, HTML, client data, logs and caches. Use server-authorized partner queries for restricted content. Only approved warning entries may be linked to public products. Restrict shared-entry edits and warn about every affected product before changes.

For large catalogs verify reference-list limits. If order cannot fit, use a validated variant integer sort rank with deterministic native-order fallback and document the consumer change. Never silently truncate. Supply example DTC and partner response fixtures plus a field-level allowlist and null fallback table. When new content is absent preserve current storefront behavior.

**Migration procedure:** Inventory definitions and values, generate a dry-run diff, back up affected values securely, apply only approved additive changes in development, verify references, test a second run with zero duplicate changes and document reversal. Never change the type of a populated field in place. Release compatible readers before writers.

## 6. Review and readiness


Compute readiness separately for each enabled channel. Proposed weights follow.

| Category | Weight | Example checks |
|---|---|---|
| Identity | 20 | Title, family, category and description |
| Media | 20 | Required placements processed with applicable alt text |
| Variants | 15 | Unique SKU, valid price, required thumbnail and valid selection |
| Merchandising | 15 | Headline, short pitch, family-specific fields |
| Safety and care | 15 | Source-backed age label, warning determination and reviewer verification |
| SEO | 10 | SEO title and description |
| Cross-selling | 5 | Valid compatible recommendation when applicable |

For each category divide passed applicable checks by total applicable checks. Multiply by its weight. Divide the sum by the total applicable weight and multiply by 100. Round once for display. Exclude genuinely inapplicable categories, with a recorded reason. Pending checks do not pass. Show “Unassessed” when no checks apply. Count each required variant check per variant. With only media half complete and all other categories complete, display 90%.

Safety and care applies only to products in the Toys division. Score a field on its resolved value: the product value if set, otherwise the family default. Hard blockers override the score. Missing required identification, unresolved safety review, duplicate SKU, missing required image, invalid price or broken required reference blocks submission. Wholesale additionally requires valid case quantities and required documents. Zero stock alone is informational. Require affirmative, source-backed review for “no warning applicable.” Claude must never generate or certify safety statements.

**Proposed workflow:** Incomplete → Ready for review → In review → Approved or Changes requested. Eligible at an unrounded score of at least 90 with no blockers. Submit records actor, channel, time, rules version and a digest of relevant content. Reviewer sees the diff, records decision and supplies a reason for rejection. A changed digest invalidates approval and returns the item for reassessment. Exclude routine inventory fluctuations. Recheck Shopify on submission and approval, including linked entries. No automatic publication or unpublication. Display the native publication state alongside the review result.

## 7. Engineering requirements


### Platform and permissions

Use the current supported Shopify CLI React Router embedded app template, TypeScript, Shopify App Bridge, Polaris web components and Shopify GraphQL Admin API. Use supported Admin UI extension components for native surfaces. Pin a supported stable API version in config, generated types, extensions and webhooks. Validate operations against that version. Use managed installation and authenticated server routes. Host the backend and worker separately from Shopify’s extension deployment. Use a durable relational database such as PostgreSQL for operational state.

| Feature | Scope candidates to verify before enabling |
|---|---|
| Read-only catalog discovery | read_products |
| Product drafts, edits and variant updates | write_products, with current user permission |
| Inventory visibility | read_inventory and read_locations only if location detail is displayed |
| File picker and uploads | read_files and write_files as required by chosen operations |
| Shared structured content | read_metaobjects and write_metaobjects for authorized entry edits |
| Definition provisioning | Verify owner-specific requirements and metaobject definition scopes separately. Isolate setup from routine editing. |
| Publication visibility | Verify read_publications if required for the chosen query. Omit publication writes. |

Generate a permission matrix per actual query/mutation. Avoid redundant read grants where write implies read. No customer, order, inventory write or payment access. Use online user context for interactive mutations. Keep background access restricted to authorized sync and revalidation. Recheck initiating privileges before a deferred write or pause for reauthorization. Validate tenant, session, resource ownership and payload server-side. Verify extension requests through the supported Shopify authentication mechanism. Store secrets in server environment variables or a secret manager.

### Write integrity and bulk operations

1. Load full paginated data and capture baseline values. Track dirty fields by owner GID. Validate types, money precision, references, roles and channel rules. Display exact changes and any potential live impact.
2. Re-read touched native values before saving. If changed, show old, current and proposed values and require resolution. This is a best-effort check with a remaining race window. Use metafieldsSet with compareDigest where available, including null for create-only intent. Respect the documented 25-field and payload limits per atomic request.
3. Use productUpdate for changed product fields and productVariantsBulkUpdate grouped by product with allowPartialUpdates set to false for each group. Use supported file operations and wait for readiness. Do not replace entire lists or product structures with partial payloads.
4. Treat multiple requests as separate commits. Track an operation ID, target IDs, expected values and per-step results. Check HTTP errors, GraphQL errors and userErrors even on HTTP 200. Re-read uncertain outcomes before retrying. Retry throttling and transient errors with bounded backoff and jitter. Never retry an invalid input unchanged.
5. Show saved, failed, skipped and conflicted counts. Retry only unresolved targets. Offer a compensating restore from before-values only if current values still match the job output. Record restoration as a new audited write. Never promise cross-request atomicity.
6. Catalog bulk editor supports assigning badges, series where applicable, wholesale eligibility and permitted price changes. Show currency, exact row count, exclusions and a downloadable failure report with spreadsheet-safe escaping. Require explicit confirmation after the dry run. Cancellation stops queued work and reports completed changes.

### Synchronization, resilience and security

Use a minimal derived catalog index for search, facets, completeness and timestamps. Scope every row by shop. Bootstrap using paginated reads or a Shopify bulk query. Subscribe to supported product create/update/delete, relevant referenced-resource changes and app uninstall events. Verify webhook signatures against the raw body, deduplicate, enqueue and refetch current state. Guard against out-of-order events and echo loops. Reconcile nightly and expose a manual refresh. On uninstall stop jobs, invalidate sessions and apply documented retention rules.

After a verified save, refresh Studio and notify authorized Next.js cache invalidation endpoints using signed, replay-resistant requests. Show pending sync or failure separately from Shopify save status. Restrict audit access and redact secrets and evidence. Log actor, resource, action, timestamp, changed keys, result and correlation ID. Sanitize rich text and validate URLs and file types. Provide an emergency read-only flag.

**Performance targets:** Measure on a seeded development catalog of 1,000 products including a 90-variant item. Target p95 first usable catalog within 2.5 seconds and editor within 3 seconds on a documented test connection. Keep local grid actions under 100 ms. Target a fresh index within 60 seconds of webhook receipt under normal load. Report sample size, throttling and measured results. These are release targets, not guarantees.

## 8. Implementation milestones


| Order | Deliverable | Exit condition |
|---|---|---|
| M0 | Discovery, fixture set, field map, access plan and schema dry run | Conflicts recorded. Demo runs without credentials. |
| M1 | Embedded authentication, role checks, paginated catalog, deep links, native block and action | Open a real dev product from Shopify, edit one mapped headline, refresh and verify persistence. |
| M2 | Draft creation, ten editor tabs, family templates, variant grid and media | Demonstrate the 90-variant product, independent galleries, exact field diffs and recovery from a failed request. |
| M3 | Review queue, separate wholesale controls, bulk jobs and sync | Verify approval invalidation, restricted access, targeted retry and native Shopify changes. |
| M4 | Next.js preview adapter, storefront contract and cache invalidation | Verify selection and add-to-cart with development data. Record any missing external integration as blocked. |
| M5 | Performance, accessibility, deployment rehearsal, rollback and handoff | Provide release report and owner checklist. Keep production untouched. |

## 9. Acceptance tests


Run unit tests for validators, scoring, mappings and authorization. Add integration tests for GraphQL errors, compare-and-set conflicts, session checks and webhook replay. Automate browser flows where practical and capture a development-store walkthrough for native extension placement.

| ID | Scenario | Passing result |
|---|---|---|
| A01 | Install in dev and open native product and variant blocks | Correct product and exact variant open. Missing permissions return a clear recovery path. |
| A02 | Create a draft, save and reload | One Shopify draft persists. No channel is published. Duplicate submission creates no second product. |
| A03 | Switch Zorbles to Orbix then back | Relevant fields change. Hidden values survive and irrelevant checks are excluded. |
| A04 | Edit six of the 90 Pocket Bippits variants and reorder all | Six records change as intended. The other 84 and native option identities remain intact. Display order persists. |
| A05 | Enter a duplicate SKU, invalid price and barcode 00123 | Errors point to rows. Barcode retains leading zeros. Invalid updates do not commit. |
| A06 | Select an unavailable preferred character and then sell out all variants | Fallback honors display order. All sold out disables purchase. Explicit variant URL retains selection. |
| A07 | Fail an upload, retry, then detach a shared photo | Failed media earns no credit. Retry succeeds once. Shared file remains available elsewhere. |
| A08 | Compute 90% with no blockers, then remove safety verification | First can submit. Second cannot. Approval of stale revision fails. |
| A09 | Inspect DTC payload, preview and network traffic as a viewer | No case terms, evidence, private files or Admin credentials appear. Direct unauthorized endpoints deny access. |
| A10 | Edit the same field in native Shopify while Studio is open | Conflict is shown and existing change survives. A native edit triggers refreshed review state. |
| A11 | Fail the second of three write batches after the first succeeds | Accurate partial status, no duplicate commits and a safe retry of unfinished work. |
| A12 | Replay webhook and preview credentials across shops | Duplicate event has no second effect. Expired, reused or cross-shop preview codes fail. |
| A13 | Change a published product and cancel confirmation | No Shopify write. Confirmed save explains immediate live impact. Review never toggles publishing. |
| A14 | Search for a product beyond page one and select all matching | Matching counts and dry-run targets agree. Unselected items remain unchanged. |
| A15 | Preview an unsaved edit on mobile and desktop | Correct draft renders in actual Next.js components. Public storefront is unchanged. Selected variant reaches the dev cart. |
| A16 | Disconnect preview service or revoke permission mid-job | Save status remains accurate. Preview failure is explicit. Further unauthorized work stops. |
| A17 | Navigate by keyboard, move a card, discard changes and return | Accessible reorder, restored baseline, visible focus and preserved catalog filters. |
| A18 | Uninstall and rehearse rollback | Jobs stop, access is invalidated and merchant-owned product data survives. Prior app release can be restored separately. |

## 10. Handoff and release


Deliver a README with exact setup, Shopify CLI, local server, test, build and deployment commands validated in the repository. Include a secret-free environment example, shop allowlist, app configuration, extension source, database migrations, worker setup, seed script, mapping sheet, storefront contracts, screenshots, test results and a short staff guide for a multi-variant character launch.

For development use a separate app configuration, isolated database and nonproduction credentials. Confirm distribution eligibility before selecting custom distribution. Run the production backend deployment and Shopify configuration/extension release as separate steps only after authorization. Document how to pin native blocks and enable capabilities progressively. Start read-only, verify one approved pilot product, then enable larger batches. Roll back by disabling writes, pausing workers, restoring the prior compatible backend and app version, and separately reconciling completed Shopify writes.

**Completion report for Claude:** List implemented features, commands run, results by acceptance ID, verified development-shop operations, outstanding dependencies, unverified assumptions and release risks. Distinguish passed, simulated, blocked and failed checks. Do not call the product production-ready while critical access, persistence, preview or recovery tests remain unverified.

### Shopify developer references

Recheck current stable documentation and generated schema before implementation.

- Shopify React Router AppProvider
- Admin UI extensions and product targets
- Access scopes
- Metafield mutation limits and concurrency
- Bulk variant updates
- Shopify CLI app deployment
