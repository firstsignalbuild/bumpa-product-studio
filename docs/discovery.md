# Bumpa Product Studio: discovery (M0)

Read from the development store on 2026-12-13 through a read-only Admin GraphQL session. No store data was changed to produce this file. Items marked "not verified" could not be read from that session and must be confirmed in the app's own environment.

## Environment

| Item | Value |
|---|---|
| Dev shop | `bumpa-redirect-dev.myshopify.com` |
| Plan | Plus (development store) |
| Currency | USD |
| Catalog size | 243 products (152 active, 89 draft, 2 archived), 962 variants, 1,105 product images |
| Production shop | bumpabuilt.com. Out of scope. Never touched. |
| Admin API version | Not verified. The discovery session does not expose its version. Pin the current stable version when the app is scaffolded and record it here. |
| App scopes | Not applicable yet. No Product Studio app exists. Derive the scope list from the permission matrix in the spec, section 7. |

## Publications

| Publication | ID |
|---|---|
| Online Store | `gid://shopify/Publication/148499890241` |
| Shop | `gid://shopify/Publication/148500054081` |
| Point of Sale | `gid://shopify/Publication/148500119617` |
| Bumpa Redirect Dev Headless (the Next.js storefront) | `gid://shopify/Publication/246292283457` |

Wholesale-only products stay published. The headless storefront filters them out, so that a B2B channel can use the same products. Studio must not unpublish them.

## Existing data owners

All custom product data lives in merchant-owned definitions in the `custom` namespace. There is no `bumpa` namespace. See `field-map.md` for every field.

| Metaobject type | Records | Storefront access | Purpose |
|---|---|---|---|
| `product_family` | 39 | Public read | Family each product belongs to. Fields: name, slug, brand, division, description. |
| `brand` | 23 | Public read | Brand records with logo, colors, hero media, SEO and `parent_brand`. |
| `division` | 4 | Public read | Top-level business division. |
| `material` | 1 | Public read | Material records. |
| `retailer_finder` | 495 | Public read | Store locator entries. Not a Studio concern. |
| `shopify--knowledge-base-fact` | 2 | None | Shopify-owned. Ignore. |

## Storefront consumer (Next.js, hosted on Replit)

- Reads `custom.category` on every variant to build the character tabs (Farm, Ocean and so on). It also queries `custom.character_category`, which has no definition in the store.
- Falls back to a keyword classifier when the field is empty.
- Shows at most 25 characters on Bitty Bippits and Pocket Bippits. The store has 81 and 90.
- Hides wholesale-only products. The mechanism (tag `channel:wholesale-only` or `custom.sales_channel`) is not verified.
- Repository access: not available during discovery. Everything in this section comes from the developer's own notes and screenshots.

## B2B

- New customer accounts are enabled.
- Two sample companies exist: Snowdevil and Powderbound.
- No wholesale catalog or price list exists yet. The staff account used for discovery lacks Markets and Catalogs permission, so `catalogCreate` and the `markets` query were denied.

## Data state that affects the build

| Fact | Count |
|---|---|
| Variants with a SKU | 0 of 962 (958 proposed SKUs are staged in a restore file, not yet loaded) |
| Variants with weight above zero | 281 of 962 |
| Variants with inventory tracking on | 0 |
| Variants with a barcode | 0 in store (549 staged) |
| Products with `custom.product_family` | 243 of 243 |
| Products with `custom.brand` or `custom.division` | 0 (staged) |
| Products with any safety field | 0 |
| Products with an SEO title | 4 |
| Images with alt text | 33 of 1,105 |
| Images linked to a variant | 601 of 1,105 |

A readiness score built on this data will show almost every product as blocked. That is accurate, and the duplicate-SKU check will have nothing to compare until SKUs are loaded.

## Conflicts found

1. **Namespace.** The spec proposes a `bumpa` namespace. Every existing field is in `custom`, and the storefront already reads `custom.category`. Use `custom`.
2. **Family type.** Spec: text with allowed values. Store: metaobject reference with 39 records and 243 values. Keep the reference.
3. **Series.** Spec: variant metaobject reference. Store: `custom.category`, a single-line text choice list with 202 values that the storefront reads. Keep it. Do not change the type of a populated field.
4. **Duplicate variant field.** `custom.variant_group` holds the same 202 values as `custom.category`. It is slated for removal. Do not read or write it.
5. **Warnings.** Spec: list of references to approved warning entries. Store: free-text `custom.safety_warning` plus five boolean hazard flags, all empty. See the field map for the proposed path.
6. **Materials.** Spec: list of text. Store: single reference to a `material` record.
7. **Wholesale exposure.** Spec: wholesale fields restricted. Store: `custom.case_quantity`, `custom.wholesale_eligible` and `custom.sales_channel` are all storefront public read.
8. **Variant count.** Spec fixture: 25 variants. Store: Pocket Bippits has 90 and Bitty Bippits has 81.
9. **Brand hierarchy.** The `brand` record already has `parent_brand`. Sub-brands (Bippits, Zorbles, Orbix under Bumpa Built) need no new field.

## Missing dependencies

- An app record in the Dev Dashboard or Partner organization that owns the dev shop
- App development permission on the dev shop for the builder
- Hosting for the backend and worker, and a PostgreSQL database
- Read access to the Next.js storefront repository, for the preview contract (M4)
- The first administrator's Shopify user for the bootstrap allowlist
- Catalogs and Markets permission, for anything that reads B2B price lists

## Not verified

- Admin API version, rate limits and bulk operation availability for the future app
- Maximum length of `list.variant_reference` and `list.product_reference` values
- How the storefront detects wholesale-only products
- Whether Shopify's Search & Discovery recommendation metafields are in use
- Extension target availability on this shop (`admin.product-details.block.render` and the variant block)

## Verification pass, 2026-12-14 (read-only)

Re-checked against bumpa-redirect-dev.myshopify.com with the read-only Shopify connector. No writes were made.

**Confirmed as written above:** every metafield definition in the field map exists with the stated type and owner, including `custom.variant_group` (202 values). Studio never reads or writes it.

**New or changed findings**

1. **Family records already carry brand and division.** `product_family` has `brand` and `division` fields. 12 of 39 families are filled (the Bippits, Zorbles and Orbix families point to the Toys & Collectibles division, handle `toys-and-collectibles`). Studio inherits product brand and division from the family when the product value is empty. This removes most of the need to stage brand and division per product.
2. **Brand hierarchy confirmed.** Bumpa Built is the master brand. Zorbles, Orbix and Bippits are sub-brands whose `parent_brand` is Bumpa Built.
3. **Wholesale-only mechanism.** 17 products carry the tag `channel:wholesale-only`, but only 1 ("Color Your Own Egg") has `custom.sales_channel = Wholesale`. The tag is the real mechanism the storefront filter uses. Tags are read-only in Studio v1, so the 16 disagreements are reported, not fixed. (Answers "How the storefront detects wholesale-only products" above, pending the storefront repo.)
4. **Pocket Bippits shape.** `gid://shopify/Product/10544974659649`, handle `mystery-eggimals`, 90 variants on the option "Character", 133 media, published on all 4 publications. Every variant is $4.99, has no SKU or barcode, is available for sale with inventory 0, and has exactly one media item. Bitty Bippits (`…/10544967483457`) has 81 variants.
5. **Search & Discovery.** Pocket Bippits has no Search & Discovery recommendation metafields. It has the `mm-google-shopping` namespace (a feed app). Studio leaves both alone.
6. **Publications in 2026-10.** `Publication.name` is deprecated. Studio reads `publication.catalog.title`, which returns names like "Channel Catalog N for X". Live-impact checks only need `isPublished`, so this is display text only.

**Admin API 2026-10 changes the app follows** (now verified, closing the first "Not verified" item)

- `ProductVariant.barcode` is deprecated in favour of `barcodes`. Writing `barcodes` replaces the whole set, so Studio edits the first barcode and keeps any others.
- `ProductVariant.image` is deprecated in favour of `media`.
- `metafields(keys:)` returns namespaced keys such as `custom.tagline`; the mapper strips `custom.`.
- `metafieldsSet` accepts at most 25 metafields per call and supports `compareDigest` (null means create-only). Studio chunks at 25 and maps `STALE_OBJECT` / `INVALID_COMPARE_DIGEST` to a conflict.
- `productVariantsBulkUpdate` runs with `allowPartialUpdates: false`; SKU is written through `inventoryItem.sku`.
- Studio's product query (`PRODUCT_QUERY`) was run against the dev store and returns the expected shape for Pocket Bippits.

**Still not verified:** extension target availability on this shop, rate limits under real bulk jobs, list-reference length limits, and anything inside the Next.js repo.
