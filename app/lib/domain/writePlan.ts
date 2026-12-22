// Section 7 write integrity: turn a set of dirty fields into an ordered list of
// separately committed GraphQL steps, detect conflicts against a fresh re-read,
// and never send partial list or structure replacements.

import { FIELD_BY_ID, FORBIDDEN_KEYS } from "./fields";
import { moneyEquals, parseMoney } from "./validation";
import { baselineValue, type VariantEdits, type VariantField } from "./variants";
import type { Gid, ProductRecord, VariantRecord } from "./types";
import { METAFIELDS_DELETE, METAFIELDS_SET, PRODUCT_UPDATE, VARIANTS_BULK_UPDATE } from "../shopify/operations";

export const METAFIELDS_SET_LIMIT = 25;
export const VARIANTS_PER_BULK_UPDATE = 250;

/** Product-level edits keyed by field id (native ids or metafield field ids). */
export type ProductEdits = Record<string, string | null>;

export interface DirtyChange {
  ownerId: Gid;
  ownerLabel: string;
  fieldId: string;
  before: string | null;
  after: string | null;
}

export interface WriteStep {
  id: string;
  kind: "productUpdate" | "metafieldsSet" | "metafieldsDelete" | "variantsBulkUpdate";
  query: string;
  variables: Record<string, unknown>;
  /** The changes this step commits, used for verification and restore. */
  changes: DirtyChange[];
}

export interface Conflict {
  ownerId: Gid;
  ownerLabel: string;
  fieldId: string;
  baseline: string | null;
  current: string | null;
  proposed: string | null;
}

const VARIANT_COL_FIELD: Record<VariantField, string> = {
  sku: "sku",
  barcode: "barcode",
  price: "price",
  category: "category",
  variant_format: "variant_format",
  display_rank: "display_rank",
  variant_image: "variant_image",
  gallery: "gallery",
};

function productValue(p: ProductRecord, fieldId: string): string | null {
  const f = FIELD_BY_ID[fieldId];
  if (!f) throw new Error(`Unknown field ${fieldId}`);
  if (f.source.kind === "metafield") return p.metafields[f.source.key] ?? null;
  switch (fieldId) {
    case "title":
      return p.title;
    case "descriptionHtml":
      return p.descriptionHtml;
    case "vendor":
      return p.vendor;
    case "productType":
      return p.productType;
    case "seoTitle":
      return p.seoTitle;
    case "seoDescription":
      return p.seoDescription;
    default:
      throw new Error(`Field ${fieldId} is not writable from Studio`);
  }
}

const norm = (v: string | null | undefined) => (v === undefined || v === "" ? null : v);

/** Collect exact changes (only fields whose value differs from baseline). */
export function collectChanges(baseline: ProductRecord, productEdits: ProductEdits, variantEdits: VariantEdits): DirtyChange[] {
  const out: DirtyChange[] = [];
  for (const [fieldId, after] of Object.entries(productEdits)) {
    const f = FIELD_BY_ID[fieldId];
    if (!f) throw new Error(`Unknown field ${fieldId}`);
    if (f.readOnly) throw new Error(`${f.label} is read-only in Studio`);
    if (f.source.kind === "app_db") continue;
    if (f.source.kind === "metafield" && FORBIDDEN_KEYS.has(f.source.key)) throw new Error(`custom.${f.source.key} must never be written`);
    const before = productValue(baseline, fieldId);
    if (norm(before) !== norm(after)) out.push({ ownerId: baseline.id, ownerLabel: baseline.title, fieldId, before, after: norm(after) });
  }
  for (const v of baseline.variants) {
    const e = variantEdits[v.id];
    if (!e) continue;
    for (const [col, raw] of Object.entries(e) as [VariantField, string][]) {
      const before = baselineValue(v, col);
      let after: string | null = raw;
      if (col === "price") {
        const p = parseMoney(raw);
        if (!p.ok) throw new Error(`${v.title}: ${p.error}`);
        after = p.value;
        const pb = parseMoney(before);
        if (pb.ok && pb.value === after) continue;
      }
      if (norm(before) !== norm(after)) out.push({ ownerId: v.id, ownerLabel: v.title, fieldId: VARIANT_COL_FIELD[col], before: norm(before), after: norm(after) });
    }
  }
  return out;
}

function currentValue(current: ProductRecord, c: DirtyChange): string | null {
  if (c.ownerId === current.id) return norm(productValue(current, c.fieldId));
  const v = current.variants.find((x) => x.id === c.ownerId);
  if (!v) return null;
  const col = (Object.keys(VARIANT_COL_FIELD) as VariantField[]).find((k) => VARIANT_COL_FIELD[k] === c.fieldId)!;
  return norm(baselineValue(v, col));
}

/**
 * Best-effort conflict check (A10): re-read touched values. If the current
 * value moved away from baseline and differs from the proposal, it is a
 * conflict the user must resolve. Remaining race window is covered by
 * compareDigest on metafields.
 */
export function detectConflicts(changes: DirtyChange[], current: ProductRecord): Conflict[] {
  const out: Conflict[] = [];
  for (const c of changes) {
    const cur = currentValue(current, c);
    const same = (a: string | null, b: string | null) => {
      if (c.fieldId === "price" && a && b) return moneyEquals(a, b);
      return norm(a) === norm(b);
    };
    if (!same(cur, c.before) && !same(cur, c.after)) {
      out.push({ ownerId: c.ownerId, ownerLabel: c.ownerLabel, fieldId: c.fieldId, baseline: c.before, current: cur, proposed: c.after });
    }
  }
  return out;
}

function metafieldTypeFor(fieldId: string): string {
  const f = FIELD_BY_ID[fieldId];
  return f.type === "money" || f.type === "rich_text" ? "single_line_text_field" : f.type;
}

/** Build the ordered steps. Each step is a separate commit. */
export function planWrites(baseline: ProductRecord, changes: DirtyChange[]): WriteStep[] {
  const steps: WriteStep[] = [];
  const variantsById = new Map(baseline.variants.map((v) => [v.id, v]));

  // 1. productUpdate for changed native product fields only.
  const nativeProduct = changes.filter((c) => c.ownerId === baseline.id && FIELD_BY_ID[c.fieldId].source.kind === "native");
  if (nativeProduct.length) {
    const product: Record<string, unknown> = { id: baseline.id };
    const seo: Record<string, string | null> = {};
    for (const c of nativeProduct) {
      if (c.fieldId === "seoTitle") seo.title = c.after ?? "";
      else if (c.fieldId === "seoDescription") seo.description = c.after ?? "";
      else product[c.fieldId] = c.after ?? "";
    }
    if (Object.keys(seo).length) product.seo = seo;
    steps.push({ id: "product", kind: "productUpdate", query: PRODUCT_UPDATE, variables: { product }, changes: nativeProduct });
  }

  // 2. metafieldsSet (25 per request) with compareDigest; deletes go separately.
  const mfChanges = changes.filter((c) => FIELD_BY_ID[c.fieldId].source.kind === "metafield");
  const sets = mfChanges.filter((c) => c.after !== null);
  const deletes = mfChanges.filter((c) => c.after === null);
  for (let i = 0; i < sets.length; i += METAFIELDS_SET_LIMIT) {
    const chunk = sets.slice(i, i + METAFIELDS_SET_LIMIT);
    const metafields = chunk.map((c) => {
      const key = (FIELD_BY_ID[c.fieldId].source as { key: string }).key;
      const digests = c.ownerId === baseline.id ? baseline.metafieldDigests : variantsById.get(c.ownerId)?.metafieldDigests;
      // null compareDigest = create-only intent when no value existed at baseline.
      const compareDigest = digests?.[key] ?? (c.before === null ? null : undefined);
      return { ownerId: c.ownerId, namespace: "custom", key, type: metafieldTypeFor(c.fieldId), value: c.after!, ...(compareDigest !== undefined ? { compareDigest } : {}) };
    });
    steps.push({ id: `metafields-${i / METAFIELDS_SET_LIMIT + 1}`, kind: "metafieldsSet", query: METAFIELDS_SET, variables: { metafields }, changes: chunk });
  }
  if (deletes.length) {
    const metafields = deletes.map((c) => ({ ownerId: c.ownerId, namespace: "custom", key: (FIELD_BY_ID[c.fieldId].source as { key: string }).key }));
    steps.push({ id: "metafields-delete", kind: "metafieldsDelete", query: METAFIELDS_DELETE, variables: { metafields }, changes: deletes });
  }

  // 3. productVariantsBulkUpdate for native variant fields, allowPartialUpdates=false.
  const nativeVariant = changes.filter((c) => c.ownerId !== baseline.id && ["sku", "barcode", "price", "variant_image"].includes(c.fieldId));
  const byVariant = new Map<Gid, DirtyChange[]>();
  for (const c of nativeVariant) byVariant.set(c.ownerId, [...(byVariant.get(c.ownerId) ?? []), c]);
  const inputs = [...byVariant.entries()].map(([id, cs]) => {
    const v = variantsById.get(id) as VariantRecord;
    const input: Record<string, unknown> = { id };
    for (const c of cs) {
      if (c.fieldId === "price") input.price = c.after;
      if (c.fieldId === "variant_image") input.mediaId = c.after;
      if (c.fieldId === "sku") input.inventoryItem = { sku: c.after ?? "" };
      if (c.fieldId === "barcode") {
        // barcodes replaces the whole set: keep secondary barcodes, swap only the primary.
        const rest = v.barcodes.slice(1);
        input.barcodes = [...(c.after ? [{ value: c.after }] : []), ...rest.map((value) => ({ value }))];
      }
    }
    return { input, cs };
  });
  for (let i = 0; i < inputs.length; i += VARIANTS_PER_BULK_UPDATE) {
    const chunk = inputs.slice(i, i + VARIANTS_PER_BULK_UPDATE);
    steps.push({
      id: `variants-${i / VARIANTS_PER_BULK_UPDATE + 1}`,
      kind: "variantsBulkUpdate",
      query: VARIANTS_BULK_UPDATE,
      variables: { productId: baseline.id, variants: chunk.map((x) => x.input) },
      changes: chunk.flatMap((x) => x.cs),
    });
  }
  return steps;
}

/** Live-impact classification for the confirmation dialog (A13). */
export function liveImpact(p: Pick<ProductRecord, "status" | "publications">): "live" | "potentially_live" | "not_live" {
  if (p.status !== "ACTIVE") return "not_live";
  if (p.publications === null) return "potentially_live";
  return p.publications.some((x) => x.isPublished) ? "live" : "not_live";
}

/** Build a compensating restore plan from before-values, only for changes whose current value still equals the job output. */
export function planRestore(current: ProductRecord, committed: DirtyChange[]): { steps: WriteStep[]; skipped: DirtyChange[] } {
  const restorable: DirtyChange[] = [];
  const skipped: DirtyChange[] = [];
  for (const c of committed) {
    const cur = currentValue(current, c);
    // Studio never leaves a variant without a photo, so adding the first one is not undone.
    const removesMainPhoto = c.fieldId === "variant_image" && norm(c.before) === null;
    if (norm(cur) === norm(c.after) && !removesMainPhoto) restorable.push({ ...c, before: c.after, after: c.before });
    else skipped.push(c);
  }
  // Digests must be current for compare-and-set on restore.
  return { steps: planWrites(current, restorable), skipped };
}
