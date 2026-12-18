# Character data contract for the headless storefront

Read live from **bumpa-redirect-dev.myshopify.com** on 2026-12-18 (Admin API, read-only). Nothing has been written yet.
Update 2026-12-18: the character fields below are now created on the dev store (optional in Shopify) and filled on Ace, Bean, Brambleberry, Ember and Frostbite Flurry. Test product: handle `bippits-characters-test` (unlisted, published to the Headless channel only).

"PR 1" = fields that [PR 1](https://github.com/firstsignalbuild/bumpa-product-studio/pull/1) would add once Chris approves.

## 1. Metaobject `character`

- Type: `character` · Display name field: `name` · Publishable: yes (all entries ACTIVE)
- Storefront access: **PUBLIC_READ** for the whole type (Shopify sets access per metaobject type, not per field)
- Entries: 195, handles `friend-<name>` (for example `friend-pip`, `friend-ace`)

| Key | Type | Required | Status | Filled | Storefront use |
|---|---|---|---|---|---|
| `name` | single_line_text_field | yes | exists | 195/195 | Name |
| `birthday` | single_line_text_field, regex `Month D` | no | exists | 195/195 | Birthday badge (text, for example `January 14`) |
| `story` | multi_line_text_field ("My Story") | no | exists | 195/195 | Story |
| `video` | file_reference (Video) | no | exists | 0 | Video tile |
| `images` | list.file_reference (Image) | no | exists | 0 | **Use for the hero + gallery** (first = hero). The storefront currently reads `gallery`; switch it to `images`. |
| `family` | single_line_text_field, choices below | no in Shopify, yes in Studio | PR 1 | — | Navy badge + hero color |
| `animal_type` | single_line_text_field | no / yes in Studio | PR 1 | — | Animal pill, Popular Animals filter |
| `personality` | list.single_line_text_field | no / yes in Studio | PR 1 | — | Personality pills |
| `friends` | list.metaobject_reference → `character` | no | PR 1 | — | Meet [Name]'s Friends |
| `birth_month` | number_integer 1–12 | no / yes in Studio | PR 1 | backfill 195 from `birthday` | Optional alternative to `birthday` |
| `birth_day` | number_integer 1–31 | no / yes in Studio | PR 1 | backfill 195 from `birthday` | Optional alternative to `birthday` |
| `character_id` | single_line_text_field, `^CH[0-9]{3,}$` | no / yes in Studio | PR 1 | — | Not read by storefront yet |
| `tagline` | single_line_text_field | no / yes in Studio | PR 1 | — | Not read by storefront yet |
| `signature_color` | color (`#72E5DA`) | no | PR 1 | — | Not read by storefront yet |

`family` choices (same list as variant `custom.category`): Dinosaurs, Farm, Pets, Ocean, Wild, Fantasy, Bugs, Reptiles & Amphibians, Novelty, Holiday. Note **Holiday** exists in the store but is not in the storefront's badge list.

There is no `gallery` key and none is planned: one image list (`images`) avoids two fields doing the same job.

## 2. Product variant metafields (namespace `custom`)

All existing ones below have Storefront access **PUBLIC_READ**.

| Key | Type | Status | Filled | Storefront ask / notes |
|---|---|---|---|---|
| `custom.character` | metaobject_reference → `character` | exists | 0 | Links variant to character. Ready to use; needs values. |
| `custom.category` | single_line_text_field (10 series) | exists | 203 | Series. Same values as character `family`. |
| `custom.variant_format` | single_line_text_field (Single, Pack, Full collection) | exists | 207 | |
| `custom.launch_date` | date_time | exists | 0 | **Overlaps the requested `release_date`.** Suggest the storefront reads `launch_date` instead of a new field. |
| `custom.retire_date` | date_time | exists | 32 | **Overlaps the requested `retired` boolean.** Retired = `retire_date` in the past. |
| `custom.new_until` | date | exists | 0 | |
| `custom.badges` / `badges_auto` / `badges_hidden` | list.single_line_text_field | exists | 3 / 0 / 0 | |
| `custom.character_name`, `character_birthday`, `character_description`, `character_images`, `character_video` | per name | exists | 0 each | Older per-variant character fields, all empty. Superseded by the metaobject; storefront should not read them. |
| `custom.size_dimension` | single_line_text_field | created 2026-12-18 | sample | For example `1.5"` |
| `custom.colorway` | single_line_text_field | created 2026-12-18 | sample | Limited edition name; `Mint` on Ace core |
| `custom.edition_limit` | number_integer (min 1) | created 2026-12-18 | sample | |
| `custom.distribution` | single_line_text_field, choices `Standard`, `Retail Exclusive` | created 2026-12-18 | sample | |
| `custom.release_date` | date | **missing** | — | See `launch_date` above |
| `custom.retired` | boolean | **missing** | — | See `retire_date` above |

Never read or write `custom.variant_group`.

## 3. Changes the headless app needs

1. Read character hero + gallery from `images` (not `gallery`).
2. Add `Holiday` to the family badge/color map.
3. Prefer `launch_date` (date_time) over `release_date`, and derive "retired" from `retire_date` ≤ now, unless Chris decides to create the separate fields.
4. Ignore the empty `custom.character_*` variant fields.
5. Everything else in its list matches the keys above.
