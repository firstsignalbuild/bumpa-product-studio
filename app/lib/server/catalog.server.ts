// FR-01 catalog: minimal derived index scoped by shop, filtered counts across
// the whole index (never just the current page), keyset pagination, saved
// views and frozen "all matching" target lists.

import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import { computeReadiness, derivePlacements, topIssues, type Placement, type Readiness } from "../domain/readiness";
import { resolveField, resolveTemplate } from "../domain/templates";
import type { CatalogContext, Gid, ProductRecord } from "../domain/types";
import { normalizeSku } from "../domain/validation";
import { findDuplicateSkus } from "../domain/variants";
import type { StudioGateway } from "./gateway";

export const PAGE_SIZE = 50;

export async function catalogContext(gateway: StudioGateway): Promise<CatalogContext> {
  const ref = await gateway.referenceData();
  const rows = await prisma.skuIndex.findMany({ where: { shop: gateway.shop } });
  const skuIndex: CatalogContext["skuIndex"] = new Map();
  for (const r of rows) skuIndex.set(r.normSku, [...(skuIndex.get(r.normSku) ?? []), { productId: r.productId, productTitle: r.productTitle, variantId: r.variantId, variantTitle: r.variantTitle }]);
  const state = await prisma.indexState.findUnique({ where: { shop: gateway.shop } });
  return { ...ref, skuIndex, skuIndexComplete: state?.status === "complete" };
}

export function wholesaleEnabled(p: ProductRecord): boolean {
  return p.metafields.wholesale_eligible === "true" || p.metafields.sales_channel === "Wholesale" || p.tags.includes("channel:wholesale-only");
}

export async function readinessInputs(shop: string, p: ProductRecord) {
  const [safety, placements, settings, docs] = await Promise.all([
    prisma.safetyVerification.findUnique({ where: { shop_productId: { shop, productId: p.id } } }),
    prisma.placementDraft.findMany({ where: { shop, productId: p.id }, orderBy: { position: "asc" } }),
    prisma.appSetting.findUnique({ where: { shop } }),
    prisma.partnerDocument.findMany({ where: { shop, productId: p.id }, select: { kind: true } }),
  ]);
  const placementList: Placement[] | null = placements.length ? placements.map((x) => ({ role: x.role as Placement["role"], mediaId: x.mediaId })) : null;
  return {
    safety: safety
      ? { verifiedAt: safety.verifiedAt.toISOString(), reviewer: safety.reviewer, sourceReference: safety.sourceReference, noWarningApplicable: safety.noWarningApplicable }
      : null,
    placements: placementList,
    wholesale: {
      requiredDocuments: settings?.wholesaleDocs ?? ["sell_sheet"],
      presentDocuments: docs.map((d) => d.kind),
      requirePackagingMedia: settings?.requirePackagingMedia ?? false,
      requireDisplayMedia: settings?.requireDisplayMedia ?? false,
    },
  };
}

export async function computeAll(shop: string, p: ProductRecord, cctx: CatalogContext, stale = false): Promise<{ dtc: Readiness; wholesale: Readiness | null; template: ReturnType<typeof resolveTemplate>; duplicates: ReturnType<typeof findDuplicateSkus> }> {
  const template = resolveTemplate(p, cctx);
  const duplicates = findDuplicateSkus(p.id, p.title, p.variants, {}, cctx);
  const extra = await readinessInputs(shop, p);
  const input = { product: p, ctx: cctx, template: template.template, duplicates, stale, ...extra };
  return {
    dtc: computeReadiness(input, "dtc"),
    wholesale: wholesaleEnabled(p) ? computeReadiness(input, "wholesale") : null,
    template,
    duplicates,
  };
}

/** Refetch a product from Shopify and rebuild its index row and SKU rows. */
export async function reindexProduct(gateway: StudioGateway, productId: Gid, cctx?: CatalogContext): Promise<"updated" | "deleted"> {
  const p = await gateway.getProduct(productId);
  const shop = gateway.shop;
  if (!p) {
    await prisma.$transaction([
      prisma.catalogIndex.deleteMany({ where: { shop, productId } }),
      prisma.skuIndex.deleteMany({ where: { shop, productId } }),
    ]);
    return "deleted";
  }
  const c = cctx ?? (await catalogContext(gateway));
  const { dtc, wholesale } = await computeAll(shop, p, c);
  const fam = p.metafields.product_family ? c.families[p.metafields.product_family] : undefined;
  const brandId = resolveField("brand", p, fam).value;
  const placements = derivePlacements(p);
  const issues = topIssues(dtc, 1);
  const mediaChecks = dtc.checks.filter((x) => x.category === "media");
  const row = {
    title: p.title,
    handle: p.handle,
    status: p.status,
    vendor: p.vendor,
    brandId,
    brandName: brandId ? (c.brands[brandId]?.name ?? null) : null,
    familyId: p.metafields.product_family ?? null,
    divisionId: resolveField("division", p, fam).value,
    collectionIds: (p.collections ?? []).map((x) => x.id),
    collections: (p.collections ?? []) as unknown as Prisma.InputJsonValue,
    tags: p.tags,
    variantCount: p.variants.length,
    thumbnailUrl: p.media.find((m) => m.id === placements[0]?.mediaId)?.url ?? null,
    mediaRequired: mediaChecks.length,
    mediaComplete: mediaChecks.filter((x) => x.result === "pass").length,
    firstIssue: issues[0]?.label ?? null,
    issueCount: dtc.blockers.length + dtc.checks.filter((x) => x.result !== "pass").length,
    dtcScore: dtc.score,
    wholesaleScore: wholesale?.score ?? null,
    dtcBlockers: dtc.blockers.length,
    wholesaleBlockers: wholesale?.blockers.length ?? 0,
    dtcEligible: dtc.eligible,
    wholesaleEnabled: !!wholesale,
    missingPhotos: dtc.checks.some((x) => (x.category === "media" || x.id.startsWith("thumb:")) && x.result !== "pass"),
    missingContent: dtc.checks.some((x) => ["identity", "merchandising", "seo"].includes(x.category) && x.result !== "pass"),
    variantIssues: dtc.checks.some((x) => x.category === "variants" && x.result !== "pass") || dtc.blockers.some((b) => b.tab === "variants"),
    wholesaleIncomplete: !!wholesale && !wholesale.eligible,
    searchText: [p.title, p.handle, ...p.variants.map((v) => v.sku ?? ""), ...p.variants.flatMap((v) => v.barcodes)].join(" ").toLowerCase(),
    shopifyUpdatedAt: new Date(p.updatedAt),
    indexedAt: new Date(),
    stale: false,
  };
  await prisma.$transaction([
    prisma.catalogIndex.upsert({ where: { shop_productId: { shop, productId } }, create: { shop, productId, ...row }, update: row }),
    prisma.skuIndex.deleteMany({ where: { shop, productId } }),
    prisma.skuIndex.createMany({
      data: p.variants
        .filter((v) => normalizeSku(v.sku))
        .map((v) => ({ shop, variantId: v.id, normSku: normalizeSku(v.sku), productId: p.id, productTitle: p.title, variantTitle: v.title })),
    }),
  ]);
  return "updated";
}

/** Full bootstrap or nightly reconcile using paginated reads. */
export async function rebuildIndex(gateway: StudioGateway, onProgress?: (done: number) => void): Promise<{ indexed: number; removed: number }> {
  const shop = gateway.shop;
  await prisma.indexState.upsert({ where: { shop }, create: { shop, status: "indexing" }, update: { status: "indexing", done: 0, message: null } });
  const seen = new Set<string>();
  let after: string | null = null;
  let done = 0;
  try {
    const cctx = await catalogContext(gateway);
    do {
      const page = await gateway.listProductIds(after, 50);
      for (const id of page.ids) {
        await reindexProduct(gateway, id, cctx);
        seen.add(id);
        done++;
        onProgress?.(done);
      }
      await prisma.indexState.update({ where: { shop }, data: { done } });
      after = page.hasNextPage ? page.endCursor : null;
    } while (after);
    const removed = await prisma.catalogIndex.deleteMany({ where: { shop, productId: { notIn: [...seen] } } });
    await prisma.skuIndex.deleteMany({ where: { shop, productId: { notIn: [...seen] } } });
    await prisma.indexState.update({ where: { shop }, data: { status: "complete", total: done, lastSyncAt: new Date() } });
    // Recompute once more so shop-wide duplicate SKU checks see the complete index.
    const full = await catalogContext(gateway);
    for (const id of seen) await reindexProduct(gateway, id, full);
    return { indexed: done, removed: removed.count };
  } catch (e) {
    await prisma.indexState.update({ where: { shop }, data: { status: "failed", message: (e as Error).message } });
    throw e;
  }
}

export type SavedView = "all" | "missing_photos" | "missing_content" | "variant_issues" | "wholesale_incomplete" | "ready_for_review" | "recently_updated";

export interface CatalogFilters {
  q?: string;
  brand?: string;
  status?: string;
  collection?: string;
  channel?: "dtc" | "wholesale";
  readiness?: "eligible" | "blocked" | "incomplete";
  updatedSince?: string;
  view?: SavedView;
}

function viewWhere(view: SavedView | undefined): Prisma.CatalogIndexWhereInput {
  switch (view) {
    case "missing_photos":
      return { missingPhotos: true };
    case "missing_content":
      return { missingContent: true };
    case "variant_issues":
      return { variantIssues: true };
    case "wholesale_incomplete":
      return { wholesaleIncomplete: true };
    case "ready_for_review":
      // Stale or unknown rows never count as ready.
      return { dtcEligible: true, stale: false };
    case "recently_updated":
      return { shopifyUpdatedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } };
    default:
      return {};
  }
}

export function buildWhere(shop: string, f: CatalogFilters): Prisma.CatalogIndexWhereInput {
  const and: Prisma.CatalogIndexWhereInput[] = [{ shop }, viewWhere(f.view)];
  if (f.q?.trim()) and.push({ searchText: { contains: f.q.trim().toLowerCase() } });
  if (f.brand) and.push({ brandId: f.brand });
  if (f.status) and.push({ status: f.status });
  if (f.collection) and.push({ collectionIds: { has: f.collection } });
  if (f.channel === "wholesale") and.push({ wholesaleEnabled: true });
  if (f.readiness === "eligible") and.push({ dtcEligible: true, stale: false });
  if (f.readiness === "blocked") and.push({ dtcBlockers: { gt: 0 } });
  if (f.readiness === "incomplete") and.push({ dtcEligible: false });
  if (f.updatedSince) and.push({ shopifyUpdatedAt: { gte: new Date(f.updatedSince) } });
  return { AND: and };
}

/** Keyset cursor: "<iso updatedAt>|<productId>". */
export async function queryCatalog(shop: string, f: CatalogFilters, cursor: string | null, pageSize = PAGE_SIZE) {
  const where = buildWhere(shop, f);
  let cursorWhere: Prisma.CatalogIndexWhereInput = {};
  if (cursor) {
    const [ts, id] = cursor.split("|");
    const d = new Date(ts);
    cursorWhere = { OR: [{ shopifyUpdatedAt: { lt: d } }, { shopifyUpdatedAt: d, productId: { lt: id } }] };
  }
  const [rows, total, viewCounts, state] = await Promise.all([
    prisma.catalogIndex.findMany({ where: { AND: [where, cursorWhere] }, orderBy: [{ shopifyUpdatedAt: "desc" }, { productId: "desc" }], take: pageSize + 1 }),
    prisma.catalogIndex.count({ where }),
    countViews(shop, { ...f, view: undefined }),
    prisma.indexState.findUnique({ where: { shop } }),
  ]);
  const hasNext = rows.length > pageSize;
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    rows: page,
    total,
    viewCounts,
    nextCursor: hasNext && last ? `${last.shopifyUpdatedAt.toISOString()}|${last.productId}` : null,
    index: state,
  };
}

export async function countViews(shop: string, base: CatalogFilters): Promise<Record<SavedView, number>> {
  const views: SavedView[] = ["all", "missing_photos", "missing_content", "variant_issues", "wholesale_incomplete", "ready_for_review", "recently_updated"];
  const counts = await Promise.all(views.map((v) => prisma.catalogIndex.count({ where: buildWhere(shop, { ...base, view: v }) })));
  return Object.fromEntries(views.map((v, i) => [v, counts[i]])) as Record<SavedView, number>;
}

/** Frozen target list for "select all matching" (A14). */
export async function allMatchingIds(shop: string, f: CatalogFilters): Promise<{ productId: string; title: string }[]> {
  return prisma.catalogIndex.findMany({ where: buildWhere(shop, f), select: { productId: true, title: true }, orderBy: [{ shopifyUpdatedAt: "desc" }, { productId: "desc" }] });
}

export async function markStale(shop: string, productId: string) {
  await prisma.catalogIndex.updateMany({ where: { shop, productId }, data: { stale: true } });
}
