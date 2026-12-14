# Schema dry run (M0)

Generated on 2026-12-14 by `schemaDryRun()` (app/lib/server/schema.server.ts) against the definitions
read from **bumpa-redirect-dev.myshopify.com** (read-only Shopify connector, same day). The demo
gateway mirrors those definitions, so `npm run provision -- --shop=…` (dry run) prints the same plan
against the live dev store once the app is installed there.

Rules applied: additive only, `custom` namespace only, never change the type of a populated field,
never touch `custom.variant_group`. Nothing below has been created. Creating needs owner approval
and `--apply`. `collectible_number` and `rarity` are skipped unless `--include-optional` is passed.
Restricted wholesale fields (`inner_pack`, `display_type`) are created with storefront access NONE.

| Owner | Key | Studio label | Field-map status | In the dev store | Action |
|---|---|---|---|---|---|
| product | custom.product_family | Product family | reuse_differs | metaobject_reference, 243 values, storefront PUBLIC_READ | none |
| product | custom.brand | Brand | reuse | metaobject_reference, 0 values, storefront PUBLIC_READ | none |
| product | custom.division | Division | reuse | metaobject_reference, 0 values, storefront PUBLIC_READ | none |
| product | custom.merchandise_category | Merchandise category | reuse | single_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.product_role | Product role | reuse | single_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.lifecycle_status | Lifecycle status | reuse | single_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.partner | Partner | reuse | single_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.tagline | Headline | reuse | single_line_text_field, 3 values, storefront PUBLIC_READ | none |
| product | custom.short_pitch | Short pitch | new | missing | create |
| product | custom.benefits | Benefits | new | missing | create |
| product | custom.badge | Badge | new | missing | create |
| product | custom.launch_date | Launch date | new | missing | create |
| product | custom.interaction | Interaction | new | missing | create |
| product | custom.picker_style | Picker style | new | missing | create |
| product | custom.card_color | Card color | new | missing | create |
| product | custom.featured | Featured | new | missing | create |
| product | custom.preferred_variant | Preferred variant | new | missing | create |
| variant | custom.category | Series | reuse_differs | single_line_text_field, 202 values, storefront PUBLIC_READ | none |
| variant | custom.variant_format | Format | reuse | single_line_text_field, 203 values, storefront PUBLIC_READ | none |
| variant | custom.design_theme | Design theme | reuse | single_line_text_field, 97 values, storefront PUBLIC_READ | none |
| variant | custom.display_rank | Display rank | new | missing | create |
| variant | custom.launch_date | Launch date | new | missing | create |
| variant | custom.gallery | Gallery | new | missing | create |
| variant | custom.collectible_number | Collectible number | new | missing | create |
| variant | custom.rarity | Rarity | new | missing | create |
| product | custom.media_placements | Media placements | new | missing | create |
| product | custom.demo | Demo video | new | missing | create |
| product | custom.material | Material | reuse_differs | metaobject_reference, 0 values, storefront PUBLIC_READ | none |
| product | custom.included_items | Included items | new | missing | create |
| product | custom.length | Length | new | missing | create |
| product | custom.width | Width | new | missing | create |
| product | custom.height | Height | new | missing | create |
| product | custom.recommended_age | Age grading | reuse | single_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.choking_hazard | Choking hazard | reuse | boolean, 0 values, storefront PUBLIC_READ | none |
| product | custom.small_parts | Small parts | reuse | boolean, 0 values, storefront PUBLIC_READ | none |
| product | custom.small_ball | Small ball | reuse | boolean, 0 values, storefront PUBLIC_READ | none |
| product | custom.contains_rubber_band | Contains rubber band | reuse | boolean, 0 values, storefront PUBLIC_READ | none |
| product | custom.contains_natural_rubber_latex | Contains natural rubber latex | reuse | boolean, 0 values, storefront PUBLIC_READ | none |
| product | custom.contains_magnets | Contains magnets | new | missing | create |
| product | custom.safety_warning | Public warning text | reuse_differs | multi_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.additional_safety_instructions | Additional safety instructions | reuse | multi_line_text_field, 0 values, storefront PUBLIC_READ | none |
| product | custom.care | Care | new | missing | create |
| product | custom.related_products | Related products | new | missing | create |
| product | custom.compatible_products | Compatible accessories | new | missing | create |
| product | custom.wholesale_eligible | Wholesale eligible | reuse | boolean, 1 values, storefront PUBLIC_READ | none |
| product | custom.sales_channel | Sales channel | reuse | single_line_text_field, 1 values, storefront PUBLIC_READ | none |
| product | custom.case_quantity | Units per case | reuse | number_integer, 0 values, storefront PUBLIC_READ | none |
| product | custom.inner_pack | Units per inner pack | new | missing | create |
| product | custom.display_type | Display type | new | missing | create |

### Conflicts

- custom.variant_group exists and duplicates custom.category. Studio never reads or writes it; retire it after readers move.

### Would create (27)

- product: custom.short_pitch (multi_line_text_field)
- product: custom.benefits (list.single_line_text_field)
- product: custom.badge (single_line_text_field)
- product: custom.launch_date (date)
- product: custom.interaction (single_line_text_field)
- product: custom.picker_style (single_line_text_field)
- product: custom.card_color (color)
- product: custom.featured (boolean)
- product: custom.preferred_variant (variant_reference)
- variant: custom.display_rank (number_integer)
- variant: custom.launch_date (date)
- variant: custom.gallery (list.file_reference)
- variant: custom.collectible_number (single_line_text_field)
- variant: custom.rarity (single_line_text_field)
- product: custom.media_placements (list.metaobject_reference)
- product: custom.demo (file_reference)
- product: custom.included_items (list.single_line_text_field)
- product: custom.length (dimension)
- product: custom.width (dimension)
- product: custom.height (dimension)
- product: custom.contains_magnets (boolean)
- product: custom.care (multi_line_text_field)
- product: custom.related_products (list.product_reference)
- product: custom.compatible_products (list.product_reference)
- product: custom.inner_pack (number_integer)
- product: custom.display_type (single_line_text_field)
- metaobject: custom.media_placement (metaobject_definition)

