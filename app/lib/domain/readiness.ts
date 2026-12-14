// Section 6: readiness scoring per channel. Pure function over a snapshot.

import { parseMoney } from "./validation";
import { resolveField, TOYS_DIVISION_HANDLE } from "./templates";
import type { DuplicateSku } from "./variants";
import type { CatalogContext, Channel, Gid, ProductRecord, TemplateId } from "./types";

export const RULES_VERSION = "readiness-2026-12-14.1";

export type CategoryId = "identity" | "media" | "variants" | "merchandising" | "safety" | "seo" | "cross_selling";

export const WEIGHTS: Record<CategoryId, number> = {
  identity: 20,
  media: 20,
  variants: 15,
  merchandising: 15,
  safety: 15,
  seo: 10,
  cross_selling: 5,
};

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  identity: "Identity",
  media: "Media",
  variants: "Variants",
  merchandising: "Merchandising",
  safety: "Safety and care",
  seo: "SEO",
  cross_selling: "Cross-selling",
};

export type CheckResult = "pass" | "fail" | "pending";

export interface Check {
  id: string;
  category: CategoryId;
  label: string;
  result: CheckResult;
  /** Editor tab and optional owner to deep-link the fix. */
  tab: string;
  ownerId?: Gid;
}

export interface Blocker {
  code:
    | "missing_identification"
    | "unresolved_safety_review"
    | "duplicate_sku"
    | "missing_required_image"
    | "invalid_price"
    | "broken_reference"
    | "invalid_case_quantity"
    | "missing_wholesale_documents"
    | "stale_data";
  message: string;
  tab: string;
  ownerId?: Gid;
}

export interface CategoryScore {
  id: CategoryId;
  applicable: boolean;
  reason?: string;
  passed: number;
  total: number;
  pending: number;
  weight: number;
}

export interface Readiness {
  channel: Channel;
  rulesVersion: string;
  /** Unrounded 0..100, or null when nothing applies ("Unassessed"). */
  score: number | null;
  display: string;
  categories: CategoryScore[];
  checks: Check[];
  blockers: Blocker[];
  eligible: boolean;
  /** Informational notes that never block (e.g. zero stock). */
  info: string[];
}

export type PlacementRole =
  | "hero"
  | "alternate"
  | "in_use"
  | "lifestyle"
  | "scale"
  | "detail"
  | "included"
  | "group"
  | "demo"
  | "packaging"
  | "retail_display";

export interface Placement {
  role: PlacementRole;
  mediaId: Gid;
}

export interface SafetyVerification {
  verifiedAt: string | null;
  reviewer: string | null;
  sourceReference: string | null;
  /** Affirmative, source-backed "no warning applicable". */
  noWarningApplicable: boolean;
}

export interface ReadinessInput {
  product: ProductRecord;
  ctx: Pick<CatalogContext, "families" | "brands" | "divisions">;
  template: TemplateId;
  placements: Placement[] | null;
  safety: SafetyVerification | null;
  duplicates: { duplicates: DuplicateSku[]; pending: boolean };
  wholesale?: { requiredDocuments: string[]; presentDocuments: string[]; requirePackagingMedia: boolean; requireDisplayMedia: boolean };
  /** True when the index row is known to lag Shopify. */
  stale?: boolean;
}

const HAZARD_FLAGS = ["choking_hazard", "small_parts", "small_ball", "contains_rubber_band", "contains_natural_rubber_latex"];

/**
 * Until `custom.media_placements` is provisioned, placements are derived from the
 * native gallery: first image = hero, second = alternate. Clearly a fallback.
 */
export function derivePlacements(product: ProductRecord): Placement[] {
  const imgs = product.media.filter((m) => m.mediaContentType === "IMAGE");
  const out: Placement[] = [];
  if (imgs[0]) out.push({ role: "hero", mediaId: imgs[0].id });
  if (imgs[1]) out.push({ role: "alternate", mediaId: imgs[1].id });
  return out;
}

export function isToysDivision(input: Pick<ReadinessInput, "product" | "ctx">): boolean {
  const fam = input.product.metafields.product_family ? input.ctx.families[input.product.metafields.product_family!] : undefined;
  const div = resolveField("division", input.product, fam).value;
  return !!div && input.ctx.divisions[div]?.handle === TOYS_DIVISION_HANDLE;
}

export function computeReadiness(input: ReadinessInput, channel: Channel): Readiness {
  const { product, ctx, template } = input;
  const fam = product.metafields.product_family ? ctx.families[product.metafields.product_family] : undefined;
  const checks: Check[] = [];
  const blockers: Blocker[] = [];
  const info: string[] = [];
  const na: Partial<Record<CategoryId, string>> = {};
  const add = (category: CategoryId, id: string, label: string, ok: boolean | "pending", tab: string, ownerId?: Gid) =>
    checks.push({ category, id, label, result: ok === "pending" ? "pending" : ok ? "pass" : "fail", tab, ownerId });

  // Identity
  add("identity", "title", "Title", product.title.trim().length > 0, "overview");
  const famId = product.metafields.product_family;
  const famValid = !!famId && !!fam;
  add("identity", "family", "Product family", famValid, "overview");
  add("identity", "category", "Shopify category", !!product.category, "overview");
  add("identity", "description", "Description", product.descriptionHtml.replace(/<[^>]+>/g, "").trim().length > 0, "overview");
  if (!product.title.trim() || !famId) blockers.push({ code: "missing_identification", message: "Title and product family are required", tab: "overview" });
  if (famId && !fam) blockers.push({ code: "broken_reference", message: "Product family points to a record that no longer exists", tab: "overview" });

  // Media
  const placements = input.placements ?? derivePlacements(product);
  const mediaById = new Map(product.media.map((m) => [m.id, m]));
  const placementOk = (role: PlacementRole) => {
    const p = placements.find((x) => x.role === role);
    const m = p ? mediaById.get(p.mediaId) : undefined;
    // Only successfully processed files earn credit; alt text is required for images.
    return !!m && m.status === "READY" && (m.mediaContentType !== "IMAGE" || !!m.alt?.trim());
  };
  const hasProcessed = (role: PlacementRole) => {
    const p = placements.find((x) => x.role === role);
    const m = p ? mediaById.get(p.mediaId) : undefined;
    return !!m && m.status === "READY";
  };
  const requiredRoles: PlacementRole[] = ["hero", "alternate"];
  if (channel === "wholesale") {
    if (input.wholesale?.requirePackagingMedia) requiredRoles.push("packaging");
    if (input.wholesale?.requireDisplayMedia) requiredRoles.push("retail_display");
  }
  for (const role of requiredRoles) add("media", `placement_${role}`, `${role.replace("_", " ")} image processed with alt text`, placementOk(role), "media");
  if (!hasProcessed("hero")) blockers.push({ code: "missing_required_image", message: "A processed hero image is required", tab: "media" });

  // Variants: each required check counts per variant.
  const dupIds = new Set(input.duplicates.duplicates.map((d) => d.variantId));
  const multiVariant = product.variants.length > 1;
  for (const v of product.variants) {
    const skuOk = !!v.sku?.trim() && !dupIds.has(v.id);
    add("variants", `sku:${v.id}`, `${v.title}: unique SKU`, skuOk && input.duplicates.pending && !!v.sku?.trim() ? "pending" : skuOk, "variants", v.id);
    const priceOk = parseMoney(v.price).ok;
    add("variants", `price:${v.id}`, `${v.title}: valid price`, priceOk, "variants", v.id);
    if (!priceOk) blockers.push({ code: "invalid_price", message: `${v.title} has an invalid price`, tab: "variants", ownerId: v.id });
    if (multiVariant) {
      add("variants", `thumb:${v.id}`, `${v.title}: thumbnail`, !!v.mediaId, "variants", v.id);
      if (!v.mediaId) blockers.push({ code: "missing_required_image", message: `${v.title} needs a thumbnail`, tab: "variants", ownerId: v.id });
    }
    if (v.availableForSale === false || v.inventoryQuantity === 0) {
      // Zero stock alone is informational.
    }
  }
  if (product.variants.every((v) => !v.availableForSale)) info.push("All variants are unavailable; the storefront will show sold out.");
  for (const d of input.duplicates.duplicates) {
    const c = d.conflicts[0];
    blockers.push({ code: "duplicate_sku", message: `${d.rowLabel}: SKU ${d.sku} is also used by ${c.productTitle} / ${c.variantTitle}`, tab: "variants", ownerId: d.variantId });
  }
  const pref = product.metafields.preferred_variant;
  if (pref) {
    const ok = product.variants.some((v) => v.id === pref);
    add("variants", "selection", "Preferred variant belongs to this product", ok, "merchandising");
    if (!ok) blockers.push({ code: "broken_reference", message: "Preferred variant does not belong to this product", tab: "merchandising" });
  }

  // Merchandising
  add("merchandising", "headline", "Headline", !!resolveField("tagline", product, fam).value, "merchandising");
  add("merchandising", "short_pitch", "Short pitch", !!product.metafields.short_pitch, "merchandising");
  if (template === "bippits" && multiVariant) {
    for (const v of product.variants) add("merchandising", `series:${v.id}`, `${v.title}: series`, !!v.metafields.category, "variants", v.id);
  }
  if (template === "zorbles" || template === "orbix") add("merchandising", "interaction", "Interaction", !!product.metafields.interaction, "merchandising");

  // Safety and care: Toys division only, scored on resolved values.
  if (!isToysDivision(input)) {
    na.safety = "Not in the Toys & Collectibles division";
  } else {
    add("safety", "age", "Age grading", !!resolveField("recommended_age", product, fam).value, "safety");
    const flags = [...HAZARD_FLAGS, "contains_magnets"].map((k) => {
      if (k === "contains_magnets") return product.metafields[k] ?? null;
      try {
        return resolveField(k, product, fam).value;
      } catch {
        return product.metafields[k] ?? null;
      }
    });
    const determined = flags.every((x) => x === "true" || x === "false");
    const anyHazard = flags.some((x) => x === "true");
    const warningText = resolveField("safety_warning", product, fam).value;
    const warningOk = determined && (anyHazard ? !!warningText : !!input.safety?.noWarningApplicable || !!warningText);
    add("safety", "warning_determination", "Warning determination", warningOk, "safety");
    const verified = !!input.safety?.verifiedAt && !!input.safety?.reviewer && !!input.safety?.sourceReference;
    add("safety", "verification", "Reviewer verification with source", verified, "safety");
    if (!verified || !warningOk) blockers.push({ code: "unresolved_safety_review", message: "Safety review is unresolved", tab: "safety" });
  }

  // SEO
  add("seo", "seo_title", "SEO title", !!resolveField("seoTitle", product, fam).value, "seo");
  add("seo", "seo_description", "SEO description", !!resolveField("seoDescription", product, fam).value, "seo");

  // Cross-selling: applicable for Zorbles (pods/add-ons) or when references exist.
  const compat = parseRefList(product.metafields.compatible_products);
  const related = parseRefList(product.metafields.related_products);
  if (template === "zorbles" || compat.length || related.length) {
    const selfLink = [...compat, ...related].includes(product.id);
    const dup = new Set(compat).size !== compat.length || new Set(related).size !== related.length;
    add("cross_selling", "compatible", "Valid compatible recommendation", compat.length > 0 && !selfLink && !dup, "cross_selling");
  } else {
    na.cross_selling = "No compatibility requirement for this template";
  }

  // Wholesale-only blockers
  if (channel === "wholesale") {
    const cq = resolveField("case_quantity", product, fam).value;
    if (!cq || !/^\d+$/.test(cq) || Number(cq) < 1) blockers.push({ code: "invalid_case_quantity", message: "Units per case must be a whole number of at least 1", tab: "wholesale" });
    const inner = product.metafields.inner_pack;
    if (cq && inner && Number(cq) % Number(inner) !== 0) blockers.push({ code: "invalid_case_quantity", message: "Inner pack must divide units per case", tab: "wholesale" });
    const missing = (input.wholesale?.requiredDocuments ?? []).filter((d) => !input.wholesale?.presentDocuments.includes(d));
    if (missing.length) blockers.push({ code: "missing_wholesale_documents", message: `Missing wholesale documents: ${missing.join(", ")}`, tab: "wholesale" });
  }

  if (input.stale) blockers.push({ code: "stale_data", message: "Index is behind Shopify; refresh before submitting", tab: "overview" });

  return finalize(channel, checks, blockers, info, na);
}

export function finalize(
  channel: Channel,
  checks: Check[],
  blockers: Blocker[],
  info: string[],
  notApplicable: Partial<Record<CategoryId, string>>,
): Readiness {
  const categories: CategoryScore[] = (Object.keys(WEIGHTS) as CategoryId[]).map((id) => {
    const cs = checks.filter((c) => c.category === id);
    const reason = notApplicable[id] ?? (cs.length === 0 ? "No checks apply" : undefined);
    return {
      id,
      applicable: !reason,
      reason,
      passed: cs.filter((c) => c.result === "pass").length,
      pending: cs.filter((c) => c.result === "pending").length,
      total: cs.length,
      weight: WEIGHTS[id],
    };
  });
  const applicable = categories.filter((c) => c.applicable);
  const totalWeight = applicable.reduce((s, c) => s + c.weight, 0);
  const score = totalWeight === 0 ? null : (applicable.reduce((s, c) => s + (c.passed / c.total) * c.weight, 0) / totalWeight) * 100;
  return {
    channel,
    rulesVersion: RULES_VERSION,
    score,
    display: score === null ? "Unassessed" : `${Math.round(score)}%`,
    categories,
    checks,
    blockers,
    eligible: score !== null && score >= 90 && blockers.length === 0,
    info,
  };
}

export function parseRefList(v: string | null | undefined): string[] {
  if (!v) return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.map(String) : [];
  } catch {
    return [];
  }
}

/** First N failing checks (for the native block's "top three issues"). */
export function topIssues(r: Readiness, n = 3): { label: string; tab: string; ownerId?: string }[] {
  const items = [
    ...r.blockers.map((b) => ({ label: b.message, tab: b.tab, ownerId: b.ownerId })),
    ...r.checks.filter((c) => c.result !== "pass").map((c) => ({ label: c.result === "pending" ? `${c.label} (pending)` : c.label, tab: c.tab, ownerId: c.ownerId })),
  ];
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.label) ? false : (seen.add(i.label), true))).slice(0, n);
}
