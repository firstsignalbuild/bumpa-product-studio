// Field registry: the executable form of docs/field-map.md.
// Every logical field Studio reads or writes is declared here once, with its
// owner, backing field, type, audience and migration status. The editor tabs,
// readiness scoring, write planner, payload allowlists and schema dry run all
// read from this list, so a field cannot be written unless it is declared.

import type { TemplateId } from "./types";

export type FieldOwner = "product" | "variant" | "family";
export type FieldStatus = "native" | "reuse" | "reuse_differs" | "new" | "internal" | "retired";
/** public = eligible for storefront allowlisting; restricted = partner/staff only; internal = app DB only. */
export type Audience = "public" | "restricted" | "internal";
export type EditorTab =
  | "overview"
  | "merchandising"
  | "media"
  | "variants"
  | "details"
  | "safety"
  | "cross_selling"
  | "wholesale"
  | "seo";

export type ValueType =
  | "single_line_text_field"
  | "multi_line_text_field"
  | "rich_text"
  | "boolean"
  | "number_integer"
  | "date"
  | "color"
  | "dimension"
  | "money"
  | "metaobject_reference"
  | "variant_reference"
  | "file_reference"
  | "list.single_line_text_field"
  | "list.product_reference"
  | "list.file_reference"
  | "list.metaobject_reference";

export type Source =
  | { kind: "native"; path: string }
  | { kind: "metafield"; namespace: "custom"; key: string }
  | { kind: "family_field"; key: string }
  | { kind: "app_db"; table: string };

export interface FieldDef {
  id: string;
  label: string;
  owner: FieldOwner;
  source: Source;
  type: ValueType;
  status: FieldStatus;
  audience: Audience;
  tab: EditorTab;
  /** Templates that show this field. Undefined = all templates. */
  templates?: TemplateId[];
  /** Allowed values for choice lists (copied from the store definition). */
  choices?: string[];
  min?: number;
  /** Key on the product_family record that provides a default (section 8). */
  familyDefault?: string;
  /** Which storefront or partner component consumes this field. */
  consumers: string[];
  help?: string;
  /** Read-only in Studio (for example, automated-collection drivers). */
  readOnly?: boolean;
  /** Capability needed to edit beyond content.edit. */
  editCapability?: "pricing.edit" | "wholesale.edit" | "safety.edit" | "sku.edit";
}

const SERIES = [
  "Dinosaurs",
  "Farm",
  "Pets",
  "Ocean",
  "Wild",
  "Fantasy",
  "Bugs",
  "Reptiles & Amphibians",
  "Novelty",
  "Holiday",
];

const mf = (key: string): Source => ({ kind: "metafield", namespace: "custom", key });
const native = (path: string): Source => ({ kind: "native", path });

export const FIELDS: FieldDef[] = [
  // 1. Identity and hierarchy
  { id: "title", label: "Title", owner: "product", source: native("title"), type: "single_line_text_field", status: "native", audience: "public", tab: "overview", consumers: ["PDP", "collection card"] },
  { id: "descriptionHtml", label: "Description", owner: "product", source: native("descriptionHtml"), type: "rich_text", status: "native", audience: "public", tab: "overview", consumers: ["PDP"] },
  { id: "handle", label: "URL handle", owner: "product", source: native("handle"), type: "single_line_text_field", status: "native", audience: "public", tab: "seo", readOnly: true, consumers: ["routing"], help: "Read-only. Studio never infers a handle change from a title edit." },
  { id: "vendor", label: "Vendor", owner: "product", source: native("vendor"), type: "single_line_text_field", status: "native", audience: "public", tab: "overview", consumers: ["Shopify admin"], help: "Holds the brand name today. Existing semantics are preserved." },
  { id: "productType", label: "Product type", owner: "product", source: native("productType"), type: "single_line_text_field", status: "native", audience: "public", tab: "overview", consumers: ["Shopify admin"] },
  { id: "tags", label: "Tags", owner: "product", source: native("tags"), type: "list.single_line_text_field", status: "native", audience: "public", tab: "overview", readOnly: true, consumers: ["47 automated collections", "wholesale filter"], help: "Read-only in v1. Tags drive automated collections." },
  { id: "product_family", label: "Product family", owner: "product", source: mf("product_family"), type: "metaobject_reference", status: "reuse_differs", audience: "public", tab: "overview", consumers: ["storefront family pages", "template selection"] },
  { id: "brand", label: "Brand", owner: "product", source: mf("brand"), type: "metaobject_reference", status: "reuse", audience: "public", tab: "overview", familyDefault: "brand", consumers: ["storefront brand pages"], help: "Inherited from the family record when empty." },
  { id: "division", label: "Division", owner: "product", source: mf("division"), type: "metaobject_reference", status: "reuse", audience: "public", tab: "overview", familyDefault: "division", consumers: ["navigation", "safety scoring scope"] },
  { id: "merchandise_category", label: "Merchandise category", owner: "product", source: mf("merchandise_category"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "overview", consumers: ["navigation"], choices: ["Fidgets", "Collectibles", "Articulated toys", "Accessories", "Games", "Containers", "Activity Kits", "Home & Drinkware", "Apparel", "Printers", "Consumables", "Parts & Accessories", "Classes", "Parties & Events", "Services", "Retail Displays", "Subscriptions", "Gift cards", "Giving"] },
  { id: "product_role", label: "Product role", owner: "product", source: mf("product_role"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "overview", consumers: ["cross-sell logic"], choices: ["Core product", "Accessory", "Bundle", "Equipment", "Replenishment", "Service", "Add-on"] },
  { id: "lifecycle_status", label: "Lifecycle status", owner: "product", source: mf("lifecycle_status"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "overview", consumers: ["merchandising"], choices: ["Draft", "Active", "Seasonal", "Discontinued"], help: "Separate from Shopify status and from Studio review state." },
  { id: "partner", label: "Partner", owner: "product", source: mf("partner"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "overview", consumers: ["experiences"] },

  // 2. Merchandising
  { id: "tagline", label: "Headline", owner: "product", source: mf("tagline"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "merchandising", familyDefault: "tagline", consumers: ["PDP hero", "collection card"] },
  { id: "short_pitch", label: "Short pitch", owner: "product", source: mf("short_pitch"), type: "multi_line_text_field", status: "new", audience: "public", tab: "merchandising", consumers: ["PDP hero"] },
  { id: "benefits", label: "Benefits", owner: "product", source: mf("benefits"), type: "list.single_line_text_field", status: "new", audience: "public", tab: "merchandising", consumers: ["PDP bullet list"] },
  { id: "badge", label: "Badge", owner: "product", source: mf("badge"), type: "single_line_text_field", status: "new", audience: "public", tab: "merchandising", choices: ["New", "Limited", "Best seller", "Back in stock"], consumers: ["collection card"] },
  { id: "launch_date", label: "Launch date", owner: "product", source: mf("launch_date"), type: "date", status: "new", audience: "public", tab: "merchandising", consumers: ["derived New badge"] },
  { id: "interaction", label: "Interaction", owner: "product", source: mf("interaction"), type: "single_line_text_field", status: "new", audience: "public", tab: "merchandising", templates: ["zorbles", "orbix"], choices: ["Squish", "Stretch", "Spin", "Click", "Articulate", "Collect"], consumers: ["PDP demo"] },
  { id: "picker_style", label: "Picker style", owner: "product", source: mf("picker_style"), type: "single_line_text_field", status: "new", audience: "public", tab: "merchandising", familyDefault: "picker_style", choices: ["Swatches", "Character cards", "Dropdown"], consumers: ["variant picker"] },
  { id: "card_color", label: "Card color", owner: "product", source: mf("card_color"), type: "color", status: "new", audience: "public", tab: "merchandising", familyDefault: "card_color", consumers: ["collection card"] },
  { id: "featured", label: "Featured", owner: "product", source: mf("featured"), type: "boolean", status: "new", audience: "public", tab: "merchandising", consumers: ["home page"] },
  { id: "preferred_variant", label: "Preferred variant", owner: "product", source: mf("preferred_variant"), type: "variant_reference", status: "new", audience: "public", tab: "merchandising", consumers: ["PDP default selection"] },

  // 3. Variants
  { id: "variant_image", label: "Main photo", owner: "variant", source: native("media[0]"), type: "file_reference", status: "native", audience: "public", tab: "variants", consumers: ["variant picker", "PDP gallery", "cart"], help: "Shopify attaches one image to a variant. Extra photos go in the gallery." },
  { id: "sku", label: "SKU", owner: "variant", source: native("sku"), type: "single_line_text_field", status: "native", audience: "public", tab: "variants", editCapability: "sku.edit", consumers: ["fulfilment", "B2B"] },
  { id: "barcode", label: "Barcode", owner: "variant", source: native("barcodes[0]"), type: "single_line_text_field", status: "native", audience: "public", tab: "variants", editCapability: "sku.edit", consumers: ["retail"], help: "Stored as text. Leading zeros are kept." },
  { id: "price", label: "Base price", owner: "variant", source: native("price"), type: "money", status: "native", audience: "public", tab: "variants", editCapability: "pricing.edit", consumers: ["PDP", "cart"], help: "Shop currency. Never changes compare-at or B2B prices." },
  { id: "category", label: "Series", owner: "variant", source: mf("category"), type: "single_line_text_field", status: "reuse_differs", audience: "public", tab: "variants", choices: SERIES, templates: ["bippits"], consumers: ["character tabs on the Next.js storefront"] },
  { id: "variant_format", label: "Format", owner: "variant", source: mf("variant_format"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "variants", choices: ["Single", "Pack", "Full collection"], consumers: ["variant picker"] },
  { id: "design_theme", label: "Design theme", owner: "variant", source: mf("design_theme"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "variants", readOnly: true, choices: ["Sports", "Animals", "Flowers", "Fun & Treats", "Letters & Numbers", "Symbols"], consumers: ["automated collections"], help: "Drives automated collections. Read-only in Studio." },
  { id: "display_rank", label: "Display rank", owner: "variant", source: mf("display_rank"), type: "number_integer", status: "new", audience: "public", tab: "variants", consumers: ["variant picker order"] },
  { id: "variant_launch_date", label: "Launch date", owner: "variant", source: mf("launch_date"), type: "date", status: "new", audience: "public", tab: "variants", consumers: ["New badge per character"] },
  { id: "gallery", label: "Extra photos", owner: "variant", source: mf("gallery"), type: "list.file_reference", status: "new", audience: "public", tab: "variants", consumers: ["PDP gallery per character"], help: "Ordered. The storefront shows the main photo first, then these." },
  { id: "collectible_number", label: "Collectible number", owner: "variant", source: mf("collectible_number"), type: "single_line_text_field", status: "new", audience: "public", tab: "variants", templates: ["bippits"], consumers: ["character card"], help: "Optional. Create only if Bumpa Built confirms it. Never invent values." },
  { id: "rarity", label: "Rarity", owner: "variant", source: mf("rarity"), type: "single_line_text_field", status: "new", audience: "public", tab: "variants", templates: ["bippits"], consumers: ["character card"], help: "Optional. Never invent rarity." },

  // 4. Media
  { id: "media_placements", label: "Media placements", owner: "product", source: mf("media_placements"), type: "list.metaobject_reference", status: "new", audience: "public", tab: "media", consumers: ["PDP gallery roles"] },
  { id: "demo", label: "Demo video", owner: "product", source: mf("demo"), type: "file_reference", status: "new", audience: "public", tab: "media", templates: ["zorbles", "orbix"], consumers: ["PDP demo"] },

  // 5. Details, safety, care
  { id: "material", label: "Material", owner: "product", source: mf("material"), type: "metaobject_reference", status: "reuse_differs", audience: "public", tab: "details", familyDefault: "default_material", consumers: ["PDP details"] },
  { id: "included_items", label: "Included items", owner: "product", source: mf("included_items"), type: "list.single_line_text_field", status: "new", audience: "public", tab: "details", consumers: ["PDP details"] },
  { id: "length", label: "Length", owner: "product", source: mf("length"), type: "dimension", status: "new", audience: "public", tab: "details", consumers: ["PDP details"], help: "Marketing dimension. Separate from shipping weight." },
  { id: "width", label: "Width", owner: "product", source: mf("width"), type: "dimension", status: "new", audience: "public", tab: "details", consumers: ["PDP details"] },
  { id: "height", label: "Height", owner: "product", source: mf("height"), type: "dimension", status: "new", audience: "public", tab: "details", consumers: ["PDP details"] },
  { id: "recommended_age", label: "Age grading", owner: "product", source: mf("recommended_age"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "safety", familyDefault: "default_recommended_age", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "choking_hazard", label: "Choking hazard", owner: "product", source: mf("choking_hazard"), type: "boolean", status: "reuse", audience: "public", tab: "safety", familyDefault: "default_choking_hazard", editCapability: "safety.edit", consumers: ["PDP safety block"], help: "Empty means not assessed, which is different from false." },
  { id: "small_parts", label: "Small parts", owner: "product", source: mf("small_parts"), type: "boolean", status: "reuse", audience: "public", tab: "safety", familyDefault: "default_small_parts", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "small_ball", label: "Small ball", owner: "product", source: mf("small_ball"), type: "boolean", status: "reuse", audience: "public", tab: "safety", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "contains_rubber_band", label: "Contains rubber band", owner: "product", source: mf("contains_rubber_band"), type: "boolean", status: "reuse", audience: "public", tab: "safety", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "contains_natural_rubber_latex", label: "Contains natural rubber latex", owner: "product", source: mf("contains_natural_rubber_latex"), type: "boolean", status: "reuse", audience: "public", tab: "safety", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "contains_magnets", label: "Contains magnets", owner: "product", source: mf("contains_magnets"), type: "boolean", status: "new", audience: "public", tab: "safety", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "safety_warning", label: "Public warning text", owner: "product", source: mf("safety_warning"), type: "multi_line_text_field", status: "reuse_differs", audience: "public", tab: "safety", familyDefault: "default_safety_warning", editCapability: "safety.edit", consumers: ["PDP safety block"], help: "Written only from approved warning library entries. Free text is not accepted." },
  { id: "additional_safety_instructions", label: "Additional safety instructions", owner: "product", source: mf("additional_safety_instructions"), type: "multi_line_text_field", status: "reuse", audience: "public", tab: "safety", editCapability: "safety.edit", consumers: ["PDP safety block"] },
  { id: "care", label: "Care", owner: "product", source: mf("care"), type: "multi_line_text_field", status: "new", audience: "public", tab: "safety", consumers: ["PDP details"] },
  { id: "safety_evidence", label: "Source reference, reviewer and verification date", owner: "product", source: { kind: "app_db", table: "SafetyVerification" }, type: "multi_line_text_field", status: "internal", audience: "internal", tab: "safety", editCapability: "safety.edit", consumers: [], help: "Internal evidence. Never written to metafields." },

  // 6. Cross-selling
  { id: "related_products", label: "Related products", owner: "product", source: mf("related_products"), type: "list.product_reference", status: "new", audience: "public", tab: "cross_selling", consumers: ["PDP related rail"] },
  { id: "compatible_products", label: "Compatible accessories", owner: "product", source: mf("compatible_products"), type: "list.product_reference", status: "new", audience: "public", tab: "cross_selling", consumers: ["PDP compatibility"] },

  // 7. Wholesale
  { id: "wholesale_eligible", label: "Wholesale eligible", owner: "product", source: mf("wholesale_eligible"), type: "boolean", status: "reuse", audience: "public", tab: "wholesale", editCapability: "wholesale.edit", consumers: ["retailer portal"], help: "Storefront public read today. See the exposure decision in the field map." },
  { id: "sales_channel", label: "Sales channel", owner: "product", source: mf("sales_channel"), type: "single_line_text_field", status: "reuse", audience: "public", tab: "wholesale", choices: ["DTC", "Wholesale", "In-store only"], editCapability: "wholesale.edit", consumers: ["retailer portal"], help: "The storefront filter reads the tag channel:wholesale-only today." },
  { id: "case_quantity", label: "Units per case", owner: "product", source: mf("case_quantity"), type: "number_integer", status: "reuse", audience: "public", tab: "wholesale", min: 1, familyDefault: "default_case_quantity", editCapability: "wholesale.edit", consumers: ["retailer portal"] },
  { id: "inner_pack", label: "Units per inner pack", owner: "product", source: mf("inner_pack"), type: "number_integer", status: "new", audience: "restricted", tab: "wholesale", min: 1, editCapability: "wholesale.edit", consumers: ["retailer portal"] },
  { id: "display_type", label: "Display type", owner: "product", source: mf("display_type"), type: "single_line_text_field", status: "new", audience: "restricted", tab: "wholesale", choices: ["Countertop", "Floor", "Peg", "Clip strip", "None"], editCapability: "wholesale.edit", consumers: ["retailer portal"] },
  { id: "wholesale_documents", label: "Sell sheet, training and assets", owner: "product", source: { kind: "app_db", table: "PartnerDocument" }, type: "list.file_reference", status: "internal", audience: "restricted", tab: "wholesale", editCapability: "wholesale.edit", consumers: ["retailer portal (authenticated)"] },

  // SEO
  { id: "seoTitle", label: "SEO title", owner: "product", source: native("seo.title"), type: "single_line_text_field", status: "native", audience: "public", tab: "seo", familyDefault: "seo_title", consumers: ["search engines"], help: "Suggested 30 to 60 characters." },
  { id: "seoDescription", label: "SEO description", owner: "product", source: native("seo.description"), type: "multi_line_text_field", status: "native", audience: "public", tab: "seo", familyDefault: "seo_description", consumers: ["search engines"], help: "Suggested 70 to 160 characters." },
];

/** Never read or write. Duplicate of custom.category, slated for removal. */
export const FORBIDDEN_KEYS = new Set(["variant_group"]);

export const FIELD_BY_ID: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((f) => [f.id, f]));

export function metafieldKey(f: FieldDef): string | null {
  return f.source.kind === "metafield" ? f.source.key : null;
}

export function fieldsForTab(tab: EditorTab, template: TemplateId, owner?: FieldOwner): FieldDef[] {
  return FIELDS.filter(
    (f) => f.tab === tab && (!f.templates || f.templates.includes(template)) && (!owner || f.owner === owner),
  );
}

/** Metafield keys a public (DTC) payload may contain. Restricted and internal fields are excluded. */
export function publicAllowlist(owner: FieldOwner): string[] {
  return FIELDS.filter((f) => f.owner === owner && f.audience === "public" && f.source.kind === "metafield").map(
    (f) => (f.source as { key: string }).key,
  );
}

export function metafieldDefinitionsToCreate(): { owner: FieldOwner; key: string; type: ValueType }[] {
  return FIELDS.filter((f) => f.status === "new" && f.source.kind === "metafield").map((f) => ({
    owner: f.owner,
    key: (f.source as { key: string }).key,
    type: f.type,
  }));
}
