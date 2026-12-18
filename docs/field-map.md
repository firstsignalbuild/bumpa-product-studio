# Bumpa Product Studio: field map (M0)

Source: metafield and metaobject definitions read from `bumpa-redirect-dev.myshopify.com` on 2026-12-13. "Values" is the number of resources with a value today. All existing definitions are merchant-owned, in the `custom` namespace, with storefront public read.

Status key: **Reuse** = exists and compatible. **Reuse, differs** = exists with a different type than the spec proposed; keep the existing type. **New** = no equivalent; create additively in `custom` after approval. **Native** = use the Shopify field.

## 1. Identity and hierarchy

| Logical field | Owner | Backing field | Type | Values | Status | Notes |
|---|---|---|---|---|---|---|
| Title, description, handle, status, vendor, type, category, tags, SEO | Product | Native | | 243 | Native | Vendor currently holds the brand name. Tags (`brand:`, `dept:`, `channel:`) drive the 47 automated collections, so do not rewrite tags from Studio in v1. |
| family | Product | `custom.product_family` | metaobject_reference to `product_family` | 243 | Reuse, differs | Spec proposed text. 39 family records. |
| brand | Product | `custom.brand` | metaobject_reference to `brand` | 0 | Reuse | 23 brand records. Values staged, not loaded. |
| sub-brand | Brand record | `brand.parent_brand` | metaobject_reference | not read | Reuse | Bippits, Zorbles and Orbix are brand records whose parent is Bumpa Built. No product field needed. |
| division | Product | `custom.division` | metaobject_reference to `division` | 0 | Reuse | 4 records. |
| merchandise category | Product | `custom.merchandise_category` | text, 19 choices | 0 | Reuse | Not in spec. Show on Overview. |
| product role | Product | `custom.product_role` | text, 7 choices | 0 | Reuse | Not in spec. |
| lifecycle status | Product | `custom.lifecycle_status` | text: Draft, Active, Seasonal, Discontinued | 0 | Reuse | Separate from Shopify status and from Studio review state. Label all three clearly. |
| partner | Product | `custom.partner` | text | 0 | Reuse | Used for experiences. |
| template | Family record | `product_family.template` | text choices: Zorbles, Orbix, Bippits, General | | New | Drives FR-04. Set on the family so products inherit it. |

## 2. Merchandising

| Logical field | Owner | Backing field | Type | Values | Status | Notes |
|---|---|---|---|---|---|---|
| headline | Product | `custom.tagline` | single_line_text_field | 3 | Reuse | Same meaning. Do not create `headline`. |
| short_pitch | Product | `custom.short_pitch` | multi_line_text_field | | New | |
| benefits | Product | `custom.benefits` | list.single_line_text_field | | New | |
| badge | Product | `custom.badge` | text choices | | New | Prefer deriving "New" from a launch date over a manual badge. |
| launch date | Product and variant | `custom.launch_date` | date | | New | Not in spec. New characters arrive as variants, so it is needed at both levels. |
| interaction | Product | `custom.interaction` | text choices | | New | |
| picker_style, card_color | Family record, product override | `product_family.picker_style`, `product_family.card_color` | text choices, color | | New | Same for every product in a family. Store on the family and allow a product override. |
| featured | Product | `custom.featured` | boolean | | New | |
| preferred_variant | Product | `custom.preferred_variant` | variant_reference | | New | |
| variant_order | Variant | `custom.display_rank` | number_integer | | New | Use the integer rank from the start. A reference list would have to hold 90 entries today and has an unverified ceiling. |

## 3. Variants

| Logical field | Owner | Backing field | Type | Values | Status | Notes |
|---|---|---|---|---|---|---|
| SKU, barcode, price, compare-at, weight, inventory, image | Variant | Native | | see discovery | Native | |
| character | Variant | Native option value | | 962 | Native | The option value is the character name. Do not duplicate it in a metafield. |
| series | Variant | `custom.category` | text, 10 choices | 202 | Reuse, differs | Choices: Dinosaurs, Farm, Pets, Ocean, Wild, Fantasy, Bugs, Reptiles & Amphibians, Novelty, Holiday. The storefront reads this key today. |
| format | Variant | `custom.variant_format` | text: Single, Pack, Full collection | 203 | Reuse | Not in spec. |
| design theme | Variant | `custom.design_theme` | text, 6 choices | 97 | Reuse | Clickers only. Used by automated collections, so its definition cannot be edited. |
| (do not use) | Variant | `custom.variant_group` | text | 202 | Retire | Duplicate of `custom.category`. Never read or write. |
| collectible_number, rarity | Variant | `custom.collectible_number`, `custom.rarity` | text | | New, optional | Create only if Bumpa Built confirms it uses them. Never invent values. |
| gallery | Variant | `custom.gallery` | list.file_reference | | New | The native variant holds one image. |
| item dimensions | Variant, product default | `custom.length`, `custom.width`, `custom.height` | dimension | | New | |

## 4. Media

| Logical field | Owner | Backing field | Type | Status | Notes |
|---|---|---|---|---|---|
| gallery order, alt text | Product | Native media | | Native | 33 of 1,105 images have alt text. |
| media_placements | Product | `custom.media_placements` | list.metaobject_reference to a new `media_placement` type (role, file, caption, order) | New | Roles: hero, alternate, in-use, lifestyle, scale, detail, included, group, demo, packaging, retail display. Matches the photo playbook's eight shots. |
| demo | Product | `custom.demo` | file_reference | New | One product already carries a native video. |

## 5. Details, safety and care

| Logical field | Owner | Backing field | Type | Values | Status | Notes |
|---|---|---|---|---|---|---|
| materials | Product | `custom.material` | metaobject_reference to `material` (single) | 0 | Reuse, differs | Spec proposed a text list. Keep the reference. Add a list field only if a product needs more than one material. |
| included_items | Product | `custom.included_items` | list.single_line_text_field | | New | |
| age_label | Product | `custom.recommended_age` | single_line_text_field | 0 | Reuse | |
| hazard determination | Product | `custom.choking_hazard`, `custom.small_parts`, `custom.small_ball`, `custom.contains_rubber_band`, `custom.contains_natural_rubber_latex` | boolean | 0 | Reuse | Not in spec. These are the source of truth for which warnings apply. Empty is "not assessed", which is different from false. |
| magnets | Product | `custom.contains_magnets` | boolean | | New | Four listings mention magnets. |
| warnings (public text) | Product | `custom.safety_warning` | multi_line_text_field | 0 | Reuse, differs | Spec proposed references to approved entries. Phase 1: Studio writes this field only from an approved warning library kept in the app database. Phase 2: add `custom.warnings` (list reference) once readers are updated. |
| additional instructions | Product | `custom.additional_safety_instructions` | multi_line_text_field | 0 | Reuse | |
| care | Product | `custom.care` | multi_line_text_field | | New | |
| country of origin | Variant | Native inventory item | | not read | Native | |
| evidence, reviewer, verification date | Revision | App database | | | Internal | Never in metafields. |

## 6. Cross-selling

| Logical field | Owner | Backing field | Status | Notes |
|---|---|---|---|---|
| related_products, compatible_products | Product | Shopify Search & Discovery recommendation metafields if in use, otherwise `custom.related_products` and `custom.compatible_products` (list.product_reference) | Verify, then reuse or new | Check for the standard fields before creating custom ones. |

## 7. Wholesale

| Logical field | Owner | Backing field | Type | Values | Status | Notes |
|---|---|---|---|---|---|---|
| wholesale_enabled | Product | `custom.wholesale_eligible` | boolean | 1 | Reuse | |
| channel | Product | `custom.sales_channel` | text: DTC, Wholesale, In-store only | 1 | Reuse | Also mirrored by the tag `channel:wholesale-only`. Studio must keep the two in step until the storefront's filter is confirmed. |
| case_pack | Product | `custom.case_quantity` | number_integer, min 1 | 0 | Reuse | Same meaning. Do not create `case_pack`. |
| inner_pack | Product | `custom.inner_pack` | number_integer | | New | |
| display_type | Product | `custom.display_type` | text choices | | New | |
| wholesale price | Variant | Shopify B2B price list | | none yet | Native | No catalog exists. Read-only link in v1. |
| sell sheet, training, assets | Product | Authenticated storage | | | Internal | |

**Exposure conflict:** the three existing wholesale fields are storefront public read. Case quantity and eligibility are low sensitivity, but the spec treats wholesale data as restricted. Decide before M3 whether to change their storefront access or accept them as public and keep only pricing and documents restricted.

## 8. Family defaults (not in spec)

Agreed direction: values that are the same for every product in a family are set once on the family and inherited. Proposed additions to the `product_family` record, all new and additive:

`template`, `tagline`, `hero_image`, `card_image`, `key_features`, `seo_title`, `seo_description`, `default_recommended_age`, `default_material`, `default_choking_hazard`, `default_small_parts`, `default_safety_warning`, `default_case_quantity`, `country_of_origin`, `picker_style`, `card_color`, `sort_order`, `status`.

Studio resolves a field as: product value if set, otherwise the family default. The editor shows which one is in effect. Readiness scoring uses the resolved value.

## 9. New definitions to approve

Nothing in this list has been created. Product: `short_pitch`, `benefits`, `badge`, `launch_date`, `interaction`, `featured`, `preferred_variant`, `media_placements`, `demo`, `included_items`, `contains_magnets`, `care`, `inner_pack`, `display_type`, `length`, `width`, `height`. Variant: `display_rank`, `gallery`, `launch_date`, optional `collectible_number` and `rarity`. Metaobject type: `media_placement`. Family record fields: section 8.

## 10. Changes after the 2026-12-14 verification

- **Brand and division** inherit from the product's family record when the product value is empty (`product_family.brand`, `product_family.division`). Studio shows the inherited value with its source and only writes a product value when someone sets one.
- **Template selection** uses the family's template first, then the family brand's handle (Bippits, Zorbles, Orbix), then General.
- **Sales channel:** the storefront filter reads the `channel:wholesale-only` tag. 16 of 17 tagged products have no matching `custom.sales_channel`. Decision needed: keep the tag as the source of truth (Studio shows a mismatch warning) or backfill the metafield in a later, approved job. Studio v1 does not edit tags.
- **Barcode** maps to `barcodes[0]` (2026-10). Other barcodes are preserved on save.
- **Proposed choice lists** for new fields are drafts for approval: badge (New, Limited, Best seller, Back in stock), interaction (Squish, Stretch, Spin, Click, Articulate, Collect), picker style (Swatches, Character cards, Dropdown), display type (Countertop, Floor, Peg, Clip strip, None), media placement roles (hero, alternate, lifestyle, scale, detail, packaging).
- **Wholesale visibility inside Studio:** users without wholesale access never receive any wholesale-tab value from the server, including the three fields that are storefront public today.
- The provisioning plan is in [schema-dry-run.md](schema-dry-run.md).

## 11. Character metaobject (added 2026-12-18)

Type `character` (display name `name`, storefront public read, publishable). 195 active entries on the dev store, handles `friend-<name>`. Variants link to it through `custom.character` (metaobject_reference, 0 values today). Code: `app/lib/domain/character.ts`; provisioning: `npm run provision:character` (dry run first, `--apply` after approval).

| Field | Key | Type | Required | Store today | Plan |
|---|---|---|---|---|---|
| Character ID | `character_id` | single line text, regex `^CH[0-9]{3,}$` | Yes | missing | Create. Studio also checks uniqueness. |
| Family | `family` | single line text, choices = the 10 variant series | Yes | missing | Create. Storefront badge and hero color. |
| Character name | `name` | single line text | Yes | exists, required, 195 filled | Reuse |
| Animal type | `animal_type` | single line text | Yes | missing | Create |
| Birthday month | `birth_month` | integer 1 to 12 | Yes | missing | Create, backfill from `birthday` |
| Birthday day | `birth_day` | integer 1 to 31 | Yes | missing | Create, backfill from `birthday`. Studio rejects impossible dates (Feb 30). |
| Personality | `personality` | list of single line text | Yes | missing | Create |
| Short tagline | `tagline` | single line text | Yes | missing | Create |
| Character story | `story` | multi-line text | Yes | exists ("My Story"), optional, 195 filled | Reuse |
| Images | `images` | list of file references (image) | Yes | exists, 0 filled | Reuse. First image is the hero, the rest the gallery. The storefront reads `gallery` today and should read `images`. |
| Character video | `video` | file reference (video) | No | exists, 0 filled | Reuse |
| Friends | `friends` | list of metaobject references (character) | No | missing | Create. Storefront falls back to same-family matches when empty. |
| Signature color | `signature_color` | color | No | missing | Create |

- **Required fields are created optional in Shopify.** None of the 195 entries has values for the new keys, so required definitions would block editing them. Studio enforces required (`validateCharacter`). Flip to required in Shopify only after every entry is filled, as a separate approved step.
- **`birthday` (text, "January 14") is kept.** It is filled on all 195 entries and may be what the storefront reads. `--backfill-birthdays` copies it into `birth_month`/`birth_day` without overwriting filled values. Retire `birthday` only after the storefront reads the new keys.
- No existing field is renamed, retyped or deleted, so current storefront reads keep working.
