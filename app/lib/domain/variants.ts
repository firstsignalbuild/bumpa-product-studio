// FR-03 variant workspace logic. Rows are always identified by Shopify GID,
// never by position or option value, so sorting and renaming are safe.

import { FIELD_BY_ID } from "./fields";
import { normalizeSku, parseMoney, validateBarcode, validateChoice, validateSku, type FieldError } from "./validation";
import { parseGallery, serializeGallery } from "./photos";
import type { CatalogContext, Gid, VariantRecord } from "./types";

/** Editable grid columns, in spreadsheet paste order. */
export type VariantColumn = "sku" | "barcode" | "price" | "category" | "variant_format" | "display_rank";
export const VARIANT_COLUMNS: VariantColumn[] = ["sku", "barcode", "price", "category", "variant_format", "display_rank"];

/** Everything editable on a variant. Photos have their own editor and never take part in paste or fill. */
export type VariantField = VariantColumn | "variant_image" | "gallery";

export type VariantEdits = Record<Gid, Partial<Record<VariantField, string>>>;

export function baselineValue(v: VariantRecord, col: VariantField): string {
  switch (col) {
    case "sku":
      return v.sku ?? "";
    case "barcode":
      return v.barcodes[0] ?? "";
    case "price":
      return v.price;
    case "display_rank":
      return v.metafields.display_rank ?? "";
    case "variant_image":
      return v.mediaId ?? "";
    case "gallery":
      return serializeGallery(parseGallery(v.metafields.gallery));
    default:
      return v.metafields[col] ?? "";
  }
}

export interface CellChange {
  variantId: Gid;
  variantTitle: string;
  column: VariantColumn;
  before: string;
  after: string;
}

/** Exact field diff: only cells whose value differs from baseline. */
export function diffVariants(variants: VariantRecord[], edits: VariantEdits): CellChange[] {
  const out: CellChange[] = [];
  for (const v of variants) {
    const e = edits[v.id];
    if (!e) continue;
    for (const col of VARIANT_COLUMNS) {
      if (!(col in e)) continue;
      const before = baselineValue(v, col);
      let after = e[col] ?? "";
      if (col === "price") {
        const p = parseMoney(after);
        if (p.ok) after = p.value;
        const pb = parseMoney(before);
        if (p.ok && pb.ok && p.value === pb.value) continue;
      }
      if (after !== before) out.push({ variantId: v.id, variantTitle: v.title, column: col, before, after });
    }
  }
  return out;
}

export function fillSelected(edits: VariantEdits, ids: Gid[], col: VariantColumn, value: string): VariantEdits {
  const next: VariantEdits = { ...edits };
  for (const id of ids) next[id] = { ...(next[id] ?? {}), [col]: value };
  return next;
}

export function selectBySeries(variants: VariantRecord[], edits: VariantEdits, series: string): Gid[] {
  return variants
    .filter((v) => (edits[v.id]?.category ?? v.metafields.category ?? "") === series)
    .map((v) => v.id);
}

export interface PastePreflight {
  changes: CellChange[];
  errors: FieldError[];
  /** Pasted rows that did not map to a visible row. */
  overflowRows: number;
}

/**
 * Spreadsheet-style paste. `targetIds` is the visible row order at paste time
 * (frozen), `startCol` is the focused column. Returns a preflight diff; nothing
 * is applied until the user accepts it.
 */
export function preflightPaste(
  variants: VariantRecord[],
  edits: VariantEdits,
  targetIds: Gid[],
  startCol: VariantColumn,
  tsv: string,
): { next: VariantEdits; preflight: PastePreflight } {
  const rows = tsv.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").map((r) => r.split("\t"));
  const startIdx = VARIANT_COLUMNS.indexOf(startCol);
  const next: VariantEdits = { ...edits };
  let overflowRows = 0;
  rows.forEach((cells, r) => {
    const id = targetIds[r];
    if (!id) {
      overflowRows++;
      return;
    }
    cells.forEach((cell, c) => {
      const col = VARIANT_COLUMNS[startIdx + c];
      if (!col) return;
      next[id] = { ...(next[id] ?? {}), [col]: cell.trim() };
    });
  });
  const changes = diffVariants(variants, next);
  const errors = validateVariantEdits(variants, next);
  return { next, preflight: { changes, errors, overflowRows } };
}

export function validateVariantEdits(variants: VariantRecord[], edits: VariantEdits): FieldError[] {
  const errors: FieldError[] = [];
  for (const v of variants) {
    const e = edits[v.id];
    if (!e) continue;
    if (e.price !== undefined) {
      const p = parseMoney(e.price);
      if (!p.ok) errors.push({ field: "price", message: p.error, ownerId: v.id, rowLabel: v.title });
    }
    if (e.barcode !== undefined) {
      const b = validateBarcode(e.barcode);
      if (!b.ok) errors.push({ field: "barcode", message: b.error, ownerId: v.id, rowLabel: v.title });
    }
    if (e.sku !== undefined) {
      const s = validateSku(e.sku);
      if (!s.ok) errors.push({ field: "sku", message: s.error, ownerId: v.id, rowLabel: v.title });
    }
    for (const col of ["category", "variant_format"] as const) {
      if (e[col] !== undefined && e[col] !== "") {
        const err = validateChoice(e[col]!, FIELD_BY_ID[col].choices, FIELD_BY_ID[col].label);
        if (err) errors.push({ field: col, message: err, ownerId: v.id, rowLabel: v.title });
      }
    }
    if (e.display_rank !== undefined && e.display_rank !== "" && !/^\d+$/.test(e.display_rank)) {
      errors.push({ field: "display_rank", message: "Display rank must be a whole number", ownerId: v.id, rowLabel: v.title });
    }
  }
  return errors;
}

export interface DuplicateSku {
  variantId: Gid;
  rowLabel: string;
  sku: string;
  conflicts: { productId: Gid; productTitle: string; variantId: Gid; variantTitle: string; scope: "grid" | "shop" }[];
}

/**
 * Detect duplicate nonempty SKUs within the grid and across the shop using
 * normalized comparison, excluding the same variant ID. When the shop index is
 * incomplete, shop-wide checks are reported as pending (they do not pass).
 */
export function findDuplicateSkus(
  productId: Gid,
  productTitle: string,
  variants: VariantRecord[],
  edits: VariantEdits,
  ctx: Pick<CatalogContext, "skuIndex" | "skuIndexComplete">,
): { duplicates: DuplicateSku[]; pending: boolean } {
  const effective = variants.map((v) => ({ v, sku: edits[v.id]?.sku ?? v.sku ?? "" }));
  const byNorm = new Map<string, typeof effective>();
  for (const row of effective) {
    const n = normalizeSku(row.sku);
    if (!n) continue;
    byNorm.set(n, [...(byNorm.get(n) ?? []), row]);
  }
  const ownIds = new Set(variants.map((v) => v.id));
  const duplicates: DuplicateSku[] = [];
  for (const row of effective) {
    const n = normalizeSku(row.sku);
    if (!n) continue;
    const conflicts: DuplicateSku["conflicts"] = [];
    for (const other of byNorm.get(n) ?? []) {
      if (other.v.id === row.v.id) continue;
      conflicts.push({ productId, productTitle, variantId: other.v.id, variantTitle: other.v.title, scope: "grid" });
    }
    for (const owner of ctx.skuIndex.get(n) ?? []) {
      if (owner.variantId === row.v.id || ownIds.has(owner.variantId)) continue;
      conflicts.push({ ...owner, scope: "shop" });
    }
    if (conflicts.length) duplicates.push({ variantId: row.v.id, rowLabel: row.v.title, sku: row.sku, conflicts });
  }
  return { duplicates, pending: !ctx.skuIndexComplete };
}

/** Move a row up or down (accessible alternative to drag). Returns the new GID order. */
export function moveRow(order: Gid[], id: Gid, delta: -1 | 1): Gid[] {
  const i = order.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const next = [...order];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function moveRowTo(order: Gid[], id: Gid, toIndex: number): Gid[] {
  const next = order.filter((x) => x !== id);
  next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, id);
  return next;
}

/**
 * Storefront display order: display_rank ascending, then native position as a
 * deterministic fallback for unranked rows.
 */
export function displayOrder(variants: VariantRecord[], edits: VariantEdits = {}): VariantRecord[] {
  const rank = (v: VariantRecord) => {
    const r = edits[v.id]?.display_rank ?? v.metafields.display_rank;
    return r === undefined || r === null || r === "" ? Number.POSITIVE_INFINITY : Number(r);
  };
  return [...variants].sort((a, b) => rank(a) - rank(b) || a.position - b.position);
}

/** Convert a full GID order into display_rank edits (1-based, step 10 to leave room). */
export function ranksFromOrder(order: Gid[], edits: VariantEdits): VariantEdits {
  const next: VariantEdits = { ...edits };
  order.forEach((id, i) => {
    next[id] = { ...(next[id] ?? {}), display_rank: String((i + 1) * 10) };
  });
  return next;
}

export type Selection =
  | { kind: "variant"; variantId: Gid; reason: "explicit_url" | "preferred" | "fallback_first_available" }
  | { kind: "sold_out"; variantId: Gid | null; purchasable: false };

/**
 * A06: preferred-variant resolution.
 * 1. An explicit valid variant URL is honored even when sold out.
 * 2. The preferred variant is used if it belongs to the product and is available.
 * 3. Otherwise the first available variant in display order.
 * 4. If none are available: sold-out state, purchase disabled.
 */
export function resolveSelection(
  variants: VariantRecord[],
  preferredId: Gid | null,
  explicitId: Gid | null,
  edits: VariantEdits = {},
): Selection & { purchasable?: boolean } {
  const byId = new Map(variants.map((v) => [v.id, v]));
  if (explicitId && byId.has(explicitId)) {
    const v = byId.get(explicitId)!;
    return { kind: "variant", variantId: v.id, reason: "explicit_url", purchasable: v.availableForSale };
  }
  const pref = preferredId ? byId.get(preferredId) : undefined;
  if (pref && pref.availableForSale) return { kind: "variant", variantId: pref.id, reason: "preferred", purchasable: true };
  const first = displayOrder(variants, edits).find((v) => v.availableForSale);
  if (first) return { kind: "variant", variantId: first.id, reason: "fallback_first_available", purchasable: true };
  return { kind: "sold_out", variantId: displayOrder(variants, edits)[0]?.id ?? null, purchasable: false };
}

export function validatePreferredVariant(variants: VariantRecord[], preferredId: Gid | null): string | null {
  if (!preferredId) return null;
  return variants.some((v) => v.id === preferredId) ? null : "Preferred variant must belong to this product";
}

export function seriesGroups(variants: VariantRecord[], edits: VariantEdits = {}): Record<string, VariantRecord[]> {
  const out: Record<string, VariantRecord[]> = {};
  for (const v of displayOrder(variants, edits)) {
    const s = edits[v.id]?.category ?? v.metafields.category ?? "Unassigned";
    (out[s || "Unassigned"] ??= []).push(v);
  }
  return out;
}
