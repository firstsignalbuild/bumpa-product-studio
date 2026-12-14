import { describe, expect, it } from "vitest";
import { FIELDS, FIELD_BY_ID, FORBIDDEN_KEYS, publicAllowlist } from "../../app/lib/domain/fields";
import { parseMoney, validateBarcode, normalizeSku, validateWholesalePacks, sanitizeRichText, csvCell } from "../../app/lib/domain/validation";
import {
  diffVariants, fillSelected, selectBySeries, preflightPaste, findDuplicateSkus, moveRow, ranksFromOrder, displayOrder,
  resolveSelection, validateVariantEdits, seriesGroups,
} from "../../app/lib/domain/variants";
import { computeReadiness, finalize, type Check } from "../../app/lib/domain/readiness";
import { resolveTemplate, templateSwitchDiff, resolveField } from "../../app/lib/domain/templates";
import { capabilitiesFor, assertCan, parseBootstrapAllowlist, isBootstrapAdmin } from "../../app/lib/domain/roles";
import { contentDigest, submit, decide, reassess, type ReviewRecord } from "../../app/lib/domain/review";
import { ctx, pocket, product } from "../helpers";

describe("field registry", () => {
  it("uses the custom namespace only and never variant_group", () => {
    for (const f of FIELDS) {
      if (f.source.kind === "metafield") {
        expect(f.source.namespace).toBe("custom");
        expect(FORBIDDEN_KEYS.has(f.source.key)).toBe(false);
      }
    }
  });
  it("does not create a second field for an existing concept", () => {
    const keys = FIELDS.filter((f) => f.source.kind === "metafield").map((f) => `${f.owner}:${(f.source as { key: string }).key}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const bad of ["headline", "case_pack", "series", "warnings", "materials", "age_label"]) {
      expect(keys.some((k) => k.endsWith(`:${bad}`))).toBe(false);
    }
  });
  it("keeps restricted and internal fields out of the public allowlist", () => {
    const allow = publicAllowlist("product");
    expect(allow).not.toContain("inner_pack");
    expect(allow).not.toContain("display_type");
    expect(allow).toContain("tagline");
  });
});

describe("validators", () => {
  it("keeps decimal precision and rejects bad prices", () => {
    expect(parseMoney("4.9")).toEqual({ ok: true, value: "4.90" });
    expect(parseMoney("$1,204.5")).toEqual({ ok: true, value: "1204.50" });
    expect(parseMoney("4.999").ok).toBe(false);
    expect(parseMoney("-1").ok).toBe(false);
    expect(parseMoney("abc").ok).toBe(false);
  });
  it("preserves barcode leading zeros (A05)", () => {
    expect(validateBarcode("00123")).toEqual({ ok: true, value: "00123" });
  });
  it("normalizes SKUs for comparison", () => {
    expect(normalizeSku("  pb-001 ")).toBe(normalizeSku("PB-001"));
  });
  it("requires inner pack to divide case pack", () => {
    expect(validateWholesalePacks("24", "6")).toEqual([]);
    expect(validateWholesalePacks("24", "5")[0].field).toBe("inner_pack");
    expect(validateWholesalePacks("0", null)[0].field).toBe("case_quantity");
  });
  it("sanitizes rich text and escapes CSV formulas", () => {
    expect(sanitizeRichText('<p onclick="x">Hi<script>alert(1)</script><a href="javascript:x">l</a></p>')).toBe("<p>Hi<a>l</a></p>");
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});

describe("variant workspace on the real 90-variant Pocket Bippits", () => {
  it("has 90 variants and groups by custom.category", () => {
    const p = pocket();
    expect(p.variants).toHaveLength(90);
    const g = seriesGroups(p.variants);
    expect(Object.keys(g)).toContain("Ocean");
    expect(Object.values(g).flat()).toHaveLength(90);
  });

  it("worked example: filter Ocean, fill six rows, fix two thumbnails; diff lists exactly the changed cells", () => {
    const p = pocket();
    const ocean = selectBySeries(p.variants, {}, "Ocean").slice(0, 6);
    expect(ocean).toHaveLength(6);
    let edits = fillSelected({}, ocean, "variant_format", "Pack");
    const diff = diffVariants(p.variants, edits);
    expect(diff).toHaveLength(6);
    expect(new Set(diff.map((d) => d.variantId))).toEqual(new Set(ocean));
    // Filling the same value they already have is not a change.
    edits = fillSelected({}, ocean, "category", "Ocean");
    expect(diffVariants(p.variants, edits)).toHaveLength(0);
  });

  it("A04: reorder all 90 then edit six; only intended rows change and option identities are untouched", () => {
    const p = pocket();
    const reversed = [...p.variants].reverse().map((v) => v.id);
    let edits = ranksFromOrder(reversed, {});
    const six = p.variants.slice(10, 16).map((v) => v.id);
    edits = fillSelected(edits, six, "sku", "PB-NEW");
    const diff = diffVariants(p.variants, edits);
    expect(diff.filter((d) => d.column === "display_rank")).toHaveLength(90);
    expect(diff.filter((d) => d.column === "sku")).toHaveLength(6);
    expect(displayOrder(p.variants, edits)[0].id).toBe(p.variants[89].id);
    expect(p.variants.every((v) => v.options.Character === v.title)).toBe(true);
  });

  it("A05: duplicate SKU, invalid price and barcode 00123 are reported per row", () => {
    const p = pocket();
    const [a, b, c] = p.variants;
    const edits = { [a.id]: { sku: "PB-1", barcode: "00123" }, [b.id]: { sku: "pb-1 " }, [c.id]: { price: "4.999" } };
    const errs = validateVariantEdits(p.variants, edits);
    expect(errs).toEqual([expect.objectContaining({ field: "price", ownerId: c.id, rowLabel: "Axolotl" })]);
    const dup = findDuplicateSkus(p.id, p.title, p.variants, edits, ctx());
    expect(dup.duplicates.map((d) => d.variantId).sort()).toEqual([a.id, b.id].sort());
    expect(diffVariants(p.variants, edits).find((d) => d.column === "barcode")?.after).toBe("00123");
  });

  it("detects shop-wide duplicates and marks unverifiable checks pending", () => {
    const p = pocket();
    const v = p.variants[0];
    const skuIndex = new Map([["ZRB-LAG", [{ productId: "gid://shopify/Product/x", productTitle: "Zorbles", variantId: "gid://shopify/ProductVariant/x", variantTitle: "Lagoon" }]]]);
    const r = findDuplicateSkus(p.id, p.title, p.variants, { [v.id]: { sku: "zrb-lag" } }, ctx({ skuIndex }));
    expect(r.duplicates[0].conflicts[0]).toMatchObject({ scope: "shop", productTitle: "Zorbles" });
    expect(findDuplicateSkus(p.id, p.title, p.variants, {}, ctx({ skuIndexComplete: false })).pending).toBe(true);
  });

  it("paste produces a preflight diff and points errors to rows", () => {
    const p = pocket();
    const ids = p.variants.slice(0, 3).map((v) => v.id);
    const { preflight } = preflightPaste(p.variants, {}, ids, "sku", "PB-1\t001\t5\nPB-2\t002\tbad\nPB-3\t003\t5.00\nPB-4\t004\t1");
    expect(preflight.overflowRows).toBe(1);
    expect(preflight.errors).toEqual([expect.objectContaining({ field: "price", rowLabel: "Ankylosaurus" })]);
    expect(preflight.changes.find((c) => c.column === "barcode" && c.after === "001")).toBeTruthy();
    expect(preflight.changes.some((c) => c.column === "price" && c.variantTitle === "Axolotl")).toBe(true);
  });

  it("move up/down is a keyboard alternative to drag", () => {
    expect(moveRow(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveRow(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
  });

  it("A06: preferred unavailable falls back by display order; all sold out disables purchase; explicit URL kept", () => {
    const p = pocket();
    const [first, second] = p.variants;
    p.variants[0] = { ...first, availableForSale: false };
    const edits = ranksFromOrder([first.id, p.variants[5].id, second.id], {});
    const s = resolveSelection(p.variants, first.id, null, edits);
    expect(s).toMatchObject({ kind: "variant", variantId: p.variants[5].id, reason: "fallback_first_available" });
    const allOut = p.variants.map((v) => ({ ...v, availableForSale: false }));
    expect(resolveSelection(allOut, first.id, null)).toMatchObject({ kind: "sold_out", purchasable: false });
    expect(resolveSelection(allOut, null, second.id)).toMatchObject({ kind: "variant", variantId: second.id, reason: "explicit_url", purchasable: false });
  });
});

describe("templates and inheritance", () => {
  it("Pocket Bippits resolves to the Bippits template via its family brand", () => {
    expect(resolveTemplate(pocket(), ctx())).toMatchObject({ template: "bippits", source: "brand_fallback" });
  });
  it("brand and division inherit from the family when the product value is empty", () => {
    const p = pocket();
    const fam = ctx().families[p.metafields.product_family!];
    expect(resolveField("brand", p, fam)).toEqual({ value: "gid://shopify/Metaobject/719602778177", source: "family" });
    p.metafields.brand = "gid://shopify/Metaobject/719601958977";
    expect(resolveField("brand", p, fam).source).toBe("product");
  });
  it("A03: switching Zorbles to Orbix and back preserves hidden values", () => {
    const values = { compatible_products: '["gid://shopify/Product/1"]', interaction: "Squish" };
    const there = templateSwitchDiff("zorbles", "orbix", values);
    expect(there.hidden).not.toContain("interaction");
    const back = templateSwitchDiff("orbix", "zorbles", values);
    expect(back.hidden).toEqual([]);
    const toBippits = templateSwitchDiff("zorbles", "bippits", values);
    expect(toBippits.hiddenWithValues).toContain("interaction");
    expect(values.interaction).toBe("Squish");
  });
});

describe("readiness", () => {
  const mk = (category: Check["category"], pass: number, fail: number): Check[] => [
    ...Array.from({ length: pass }, (_, i) => ({ id: `${category}${i}`, category, label: "x", result: "pass" as const, tab: "x" })),
    ...Array.from({ length: fail }, (_, i) => ({ id: `${category}f${i}`, category, label: "x", result: "fail" as const, tab: "x" })),
  ];
  it("media half complete with all else complete displays 90%", () => {
    const checks = [...mk("identity", 4, 0), ...mk("media", 1, 1), ...mk("variants", 3, 0), ...mk("merchandising", 2, 0), ...mk("safety", 3, 0), ...mk("seo", 2, 0), ...mk("cross_selling", 1, 0)];
    const r = finalize("dtc", checks, [], [], {});
    expect(r.display).toBe("90%");
    expect(r.eligible).toBe(true);
  });
  it("pending checks do not pass; no applicable checks is Unassessed", () => {
    const r = finalize("dtc", [{ id: "a", category: "seo", label: "x", result: "pending", tab: "seo" }], [], [], {});
    expect(r.score).toBe(0);
    expect(finalize("dtc", [], [], [], {}).display).toBe("Unassessed");
  });
  it("A08: 90% with no blockers can submit; removing safety verification blocks; stale approval fails", () => {
    const p = pocket();
    const c = ctx();
    p.descriptionHtml = "<p>Desc</p>";
    p.seoTitle = "Pocket Bippits collectible 3D printed fidgets";
    p.seoDescription = "Ninety pocket-sized characters to collect.";
    p.metafields.short_pitch = "Collect them all";
    p.metafields.recommended_age = "3+";
    for (const k of ["choking_hazard", "small_parts", "small_ball", "contains_rubber_band", "contains_natural_rubber_latex", "contains_magnets"]) p.metafields[k] = "false";
    p.media = p.media.map((m) => ({ ...m, alt: "Pocket Bippits" }));
    p.variants = p.variants.map((v, i) => ({ ...v, sku: `PB-${String(i + 1).padStart(3, "0")}` }));
    const safety = { verifiedAt: "2026-12-14", reviewer: "QA", sourceReference: "Test report 42", noWarningApplicable: true };
    const base = { product: p, ctx: c, template: "bippits" as const, placements: null, safety, duplicates: { duplicates: [], pending: false } };
    const r1 = computeReadiness(base, "dtc");
    expect(r1.blockers).toEqual([]);
    expect(r1.score).toBe(100);
    const rec: ReviewRecord = { channel: "dtc", state: "incomplete", digest: null, rulesVersion: null, submittedBy: null, decidedBy: null, reason: null };
    const d1 = contentDigest(p, "dtc");
    const submitted = submit(rec, r1, d1, "merch");
    expect(submitted.state).toBe("in_review");

    const r2 = computeReadiness({ ...base, safety: null }, "dtc");
    expect(r2.blockers.map((b) => b.code)).toContain("unresolved_safety_review");
    expect(() => submit(rec, r2, d1, "merch")).toThrow(/Not eligible/);

    const changed = { ...p, title: "Pocket Bippits!" };
    expect(() => decide(submitted, "approve", contentDigest(changed, "dtc"), r1, "rev", null)).toThrow(/changed after/);
    expect(decide(submitted, "approve", d1, r1, "rev", null).state).toBe("approved");
    expect(reassess({ ...submitted, state: "approved" }, contentDigest(changed, "dtc"), r1).state).toBe("ready_for_review");
  });
  it("safety applies only to the Toys division", () => {
    const filament = product("gid://shopify/Product/fixture-3");
    const r = computeReadiness({ product: filament, ctx: ctx(), template: "general", placements: null, safety: null, duplicates: { duplicates: [], pending: false } }, "dtc");
    expect(r.categories.find((c) => c.id === "safety")).toMatchObject({ applicable: false });
  });
  it("inventory changes do not change the review digest", () => {
    const p = pocket();
    const q = { ...p, variants: p.variants.map((v) => ({ ...v, inventoryQuantity: 7, availableForSale: false })) };
    expect(contentDigest(q, "dtc")).toBe(contentDigest(p, "dtc"));
  });
  it("wholesale requires valid case quantity", () => {
    const p = product("gid://shopify/Product/fixture-4");
    p.metafields.inner_pack = "5";
    const r = computeReadiness({ product: p, ctx: ctx(), template: "general", placements: null, safety: null, duplicates: { duplicates: [], pending: false } }, "wholesale");
    expect(r.blockers.map((b) => b.code)).toContain("invalid_case_quantity");
  });
});

describe("roles", () => {
  it("denies unassigned privileges and allows combined roles", () => {
    const merch = capabilitiesFor(["merchandiser"]);
    expect(() => assertCan(merch, "pricing.edit")).toThrow(/permission/);
    expect(() => assertCan(merch, "review.decide")).toThrow();
    const both = capabilitiesFor(["merchandiser", "catalog_manager"]);
    expect(() => assertCan(both, "pricing.edit")).not.toThrow();
    expect(capabilitiesFor(["viewer"]).has("wholesale.read")).toBe(false);
  });
  it("bootstrap allowlist is exact per shop and user", () => {
    const a = parseBootstrapAllowlist("bumpa-redirect-dev.myshopify.com:123, other.myshopify.com:9");
    expect(isBootstrapAdmin(a, "bumpa-redirect-dev.myshopify.com", "123")).toBe(true);
    expect(isBootstrapAdmin(a, "bumpa-redirect-dev.myshopify.com", "9")).toBe(false);
  });
  it("readonly fields cannot be edited", () => {
    expect(FIELD_BY_ID.tags.readOnly).toBe(true);
    expect(FIELD_BY_ID.design_theme.readOnly).toBe(true);
  });
});
