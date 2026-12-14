// FR-04 conditional templates and section 5 family inheritance.

import { FIELDS, FIELD_BY_ID, type FieldDef } from "./fields";
import type { CatalogContext, FamilyRecord, ProductRecord, TemplateId } from "./types";

export const TEMPLATE_CONFIG_VERSION = "2026-12-14.1";

export interface TemplateConfig {
  id: TemplateId;
  label: string;
  /** Suggested inputs shown on the template (field ids). */
  fields: string[];
  storefrontBehavior: string;
}

export const TEMPLATES: Record<TemplateId, TemplateConfig> = {
  zorbles: {
    id: "zorbles",
    label: "Zorbles",
    fields: ["interaction", "picker_style", "card_color", "demo", "compatible_products", "length", "width", "height"],
    storefrontBehavior: "Swatches, interaction clip, compatible add-ons",
  },
  orbix: {
    id: "orbix",
    label: "Orbix",
    fields: ["interaction", "picker_style", "card_color", "demo", "care", "length", "width", "height"],
    storefrontBehavior: "Swatches and motion demonstration",
  },
  bippits: {
    id: "bippits",
    label: "Bippits",
    fields: ["category", "collectible_number", "rarity", "picker_style", "compatible_products"],
    storefrontBehavior: "Grouped character picker with individual availability",
  },
  general: {
    id: "general",
    label: "Accessories / other",
    fields: ["compatible_products", "included_items", "length", "width", "height"],
    storefrontBehavior: "Standard gallery and compatibility links",
  },
};

/**
 * Template comes from the product's family record. Until `product_family.template`
 * is provisioned, fall back to a deterministic mapping from the family's brand
 * so the editor is usable today. Unknown families use the general template and
 * raise a mapping task.
 */
export function resolveTemplate(
  product: Pick<ProductRecord, "metafields">,
  ctx: Pick<CatalogContext, "families" | "brands">,
): { template: TemplateId; source: "family" | "brand_fallback" | "unknown"; mappingTask: boolean } {
  const famId = product.metafields.product_family;
  const fam = famId ? ctx.families[famId] : undefined;
  if (fam?.template) return { template: fam.template, source: "family", mappingTask: false };
  const brand = fam?.brandId ? ctx.brands[fam.brandId] : undefined;
  const byHandle: Record<string, TemplateId> = { zorbles: "zorbles", orbix: "orbix", bippits: "bippits" };
  if (brand && byHandle[brand.handle]) return { template: byHandle[brand.handle], source: "brand_fallback", mappingTask: true };
  return { template: "general", source: "unknown", mappingTask: true };
}

export function isFieldInTemplate(field: FieldDef, template: TemplateId): boolean {
  return !field.templates || field.templates.includes(template);
}

/**
 * A03: switching template shows a diff of fields that become visible or hidden.
 * Hidden values are preserved (never cleared) and excluded from scoring.
 */
export function templateSwitchDiff(
  from: TemplateId,
  to: TemplateId,
  values: Record<string, unknown>,
): { shown: string[]; hidden: string[]; hiddenWithValues: string[] } {
  const visible = (t: TemplateId) => new Set(FIELDS.filter((f) => isFieldInTemplate(f, t)).map((f) => f.id));
  const a = visible(from);
  const b = visible(to);
  const shown = [...b].filter((id) => !a.has(id));
  const hidden = [...a].filter((id) => !b.has(id));
  const hiddenWithValues = hidden.filter((id) => values[id] !== undefined && values[id] !== null && values[id] !== "");
  return { shown, hidden, hiddenWithValues };
}

export type ResolvedSource = "product" | "family" | "none";
export interface Resolved<T = string | null> {
  value: T;
  source: ResolvedSource;
}

/** Product value if set, otherwise the family default. The editor shows which one is in effect. */
export function resolveField(
  fieldId: string,
  product: Pick<ProductRecord, "metafields" | "seoTitle" | "seoDescription">,
  family: FamilyRecord | undefined,
): Resolved {
  const f = FIELD_BY_ID[fieldId];
  if (!f) throw new Error(`Unknown field ${fieldId}`);
  let own: string | null = null;
  if (f.source.kind === "metafield") own = product.metafields[f.source.key] ?? null;
  else if (fieldId === "seoTitle") own = product.seoTitle;
  else if (fieldId === "seoDescription") own = product.seoDescription;
  if (own !== null && own !== "") return { value: own, source: "product" };
  if (f.familyDefault && family) {
    const v =
      f.familyDefault === "brand"
        ? family.brandId
        : f.familyDefault === "division"
          ? family.divisionId
          : family.defaults[f.familyDefault] ?? null;
    if (v !== null && v !== undefined && v !== "") return { value: v, source: "family" };
  }
  return { value: null, source: "none" };
}

export const TOYS_DIVISION_HANDLE = "toys-and-collectibles";
