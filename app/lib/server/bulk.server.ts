// Section 7 bulk operations: dry run over a frozen target list, explicit
// confirmation, per-target results, cancellation, targeted retry and a
// spreadsheet-safe failure report.

import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import { runSteps } from "../domain/executor";
import { FIELD_BY_ID } from "../domain/fields";
import { capabilitiesFor, type Capability } from "../domain/roles";
import { resolveTemplate } from "../domain/templates";
import type { Gid, ProductRecord } from "../domain/types";
import { csvCell, parseMoney } from "../domain/validation";
import { detectConflicts, planWrites, type DirtyChange } from "../domain/writePlan";
import { audit } from "./audit.server";
import { allMatchingIds, catalogContext, reindexProduct, type CatalogFilters } from "./catalog.server";
import { requireCap, requireWritable, rolesFor, type StudioContext } from "./context.server";
import type { StudioGateway } from "./gateway";
import { reassessProduct } from "./review.server";

export type BulkKind = "badge" | "series" | "wholesale_eligible" | "price";

export interface BulkParams {
  badge?: string | null;
  series?: string;
  wholesaleEligible?: boolean;
  /** Price change: set an exact price, or adjust by a percentage. Base price only. */
  price?: { mode: "set"; value: string } | { mode: "percent"; value: number };
}

const KIND_CAP: Record<BulkKind, Capability> = { badge: "content.edit", series: "content.edit", wholesale_eligible: "wholesale.edit", price: "pricing.edit" };

/** Compute the exact per-product changes for a bulk action, or an exclusion reason. */
export function bulkChanges(kind: BulkKind, params: BulkParams, p: ProductRecord, template: string): { changes: DirtyChange[] } | { excluded: string } {
  const productChange = (fieldId: string, after: string | null): DirtyChange[] => {
    const key = (FIELD_BY_ID[fieldId].source as { key: string }).key;
    const before = p.metafields[key] ?? null;
    return before === after ? [] : [{ ownerId: p.id, ownerLabel: p.title, fieldId, before, after }];
  };
  switch (kind) {
    case "badge": {
      const b = params.badge ?? null;
      if (b && !FIELD_BY_ID.badge.choices?.includes(b)) return { excluded: "Unknown badge" };
      const c = productChange("badge", b);
      return c.length ? { changes: c } : { excluded: "Already has this badge" };
    }
    case "wholesale_eligible": {
      const c = productChange("wholesale_eligible", params.wholesaleEligible ? "true" : "false");
      return c.length ? { changes: c } : { excluded: "Already set" };
    }
    case "series": {
      if (template !== "bippits") return { excluded: "Series applies only to the Bippits template" };
      if (!params.series || !FIELD_BY_ID.category.choices?.includes(params.series)) return { excluded: "Unknown series" };
      // Only fills variants with no series; never overwrites an existing assignment in bulk.
      const changes = p.variants
        .filter((v) => !v.metafields.category)
        .map((v) => ({ ownerId: v.id, ownerLabel: `${p.title} / ${v.title}`, fieldId: "category", before: null, after: params.series! }));
      return changes.length ? { changes } : { excluded: "Every variant already has a series" };
    }
    case "price": {
      const pr = params.price;
      if (!pr) return { excluded: "No price change given" };
      const changes: DirtyChange[] = [];
      for (const v of p.variants) {
        let after: string;
        if (pr.mode === "set") {
          const m = parseMoney(pr.value);
          if (!m.ok) return { excluded: m.error };
          after = m.value;
        } else {
          // Integer cents math; never floats for stored values.
          const cents = Math.round(Number(v.price) * 100);
          const next = Math.round((cents * (100 + pr.value)) / 100);
          if (next <= 0) return { excluded: "Price would drop to zero or below" };
          after = (next / 100).toFixed(2);
        }
        const cur = parseMoney(v.price);
        if (!cur.ok || after !== cur.value) {
          changes.push({ ownerId: v.id, ownerLabel: `${p.title} / ${v.title}`, fieldId: "price", before: v.price, after });
        }
      }
      return changes.length ? { changes } : { excluded: "No price would change" };
    }
  }
}

export async function createDryRun(ctx: StudioContext, kind: BulkKind, params: BulkParams, target: { filters: CatalogFilters } | { productIds: Gid[] }) {
  requireCap(ctx, "bulk.run");
  requireCap(ctx, KIND_CAP[kind]);
  const ids = "productIds" in target ? target.productIds : (await allMatchingIds(ctx.shop, target.filters)).map((r) => r.productId);
  const cctx = await catalogContext(ctx.gateway);
  const targets: Prisma.BulkJobTargetCreateWithoutJobInput[] = [];
  for (const id of ids) {
    const p = await ctx.gateway.getProduct(id);
    if (!p) {
      targets.push({ productId: id, label: id, status: "excluded", message: "Product no longer exists" });
      continue;
    }
    const r = bulkChanges(kind, params, p, resolveTemplate(p, cctx).template);
    if ("excluded" in r) targets.push({ productId: id, label: p.title, status: "excluded", message: r.excluded });
    else targets.push({ productId: id, label: p.title, status: "pending", before: r.changes as unknown as Prisma.InputJsonValue, after: r.changes as unknown as Prisma.InputJsonValue });
  }
  const job = await prisma.bulkJob.create({
    data: { shop: ctx.shop, actor: ctx.userId, actorName: ctx.userName, kind, params: params as Prisma.InputJsonValue, status: "dry_run", total: ids.length, targets: { create: targets } },
    include: { targets: true },
  });
  await audit(ctx, { resource: `bulk:${job.id}`, action: "bulk.dry_run", result: "created", detail: { kind, total: ids.length } });
  return job;
}

export async function confirmJob(ctx: StudioContext, jobId: string) {
  requireWritable(ctx);
  requireCap(ctx, "bulk.run");
  const job = await prisma.bulkJob.findFirst({ where: { id: jobId, shop: ctx.shop } });
  if (!job) throw new Response("Job not found", { status: 404 });
  requireCap(ctx, KIND_CAP[job.kind as BulkKind]);
  if (job.status !== "dry_run") throw new Response("Job was already confirmed", { status: 409 });
  await prisma.bulkJob.update({ where: { id: jobId }, data: { status: "queued" } });
  await audit(ctx, { resource: `bulk:${jobId}`, action: "bulk.confirm", result: "queued" });
}

export async function cancelJob(ctx: StudioContext, jobId: string) {
  requireCap(ctx, "bulk.run");
  await prisma.bulkJob.updateMany({ where: { id: jobId, shop: ctx.shop }, data: { cancelRequested: true } });
  await prisma.bulkJob.updateMany({ where: { id: jobId, shop: ctx.shop, status: { in: ["dry_run", "queued"] } }, data: { status: "cancelled" } });
  await audit(ctx, { resource: `bulk:${jobId}`, action: "bulk.cancel", result: "requested" });
}

/** Re-queue only failed targets. Conflicted targets need a fresh dry run. */
export async function retryJob(ctx: StudioContext, jobId: string) {
  requireWritable(ctx);
  requireCap(ctx, "bulk.run");
  const job = await prisma.bulkJob.findFirst({ where: { id: jobId, shop: ctx.shop } });
  if (!job) throw new Response("Job not found", { status: 404 });
  const r = await prisma.bulkJobTarget.updateMany({ where: { jobId, status: "failed" }, data: { status: "pending", message: null } });
  await prisma.bulkJob.update({ where: { id: jobId }, data: { status: "queued", cancelRequested: false } });
  await audit(ctx, { resource: `bulk:${jobId}`, action: "bulk.retry", result: "queued", detail: { requeued: r.count } });
  return r.count;
}

/**
 * Process one queued job. The worker calls this with a gateway for the shop.
 * Before each target the initiating user's Studio privileges are rechecked;
 * if they no longer hold the capability the job pauses for reauthorization.
 */
export async function processJob(jobId: string, gateway: StudioGateway, opts: { recheck?: boolean } = {}) {
  const job = await prisma.bulkJob.findUnique({ where: { id: jobId } });
  if (!job || !["queued", "running"].includes(job.status)) return;
  await prisma.bulkJob.update({ where: { id: jobId }, data: { status: "running" } });
  const targets = await prisma.bulkJobTarget.findMany({ where: { jobId, status: "pending" }, orderBy: { label: "asc" } });
  const ctxLike = { shop: job.shop, userId: job.actor, correlationId: `bulk:${jobId}`, gateway };
  for (const t of targets) {
    const fresh = await prisma.bulkJob.findUnique({ where: { id: jobId } });
    if (fresh?.cancelRequested) break;
    if (opts.recheck !== false) {
      const caps = capabilitiesFor(await rolesFor(job.shop, job.actor));
      if (!caps.has("bulk.run") || !caps.has(KIND_CAP[job.kind as BulkKind])) {
        await prisma.bulkJob.update({ where: { id: jobId }, data: { status: "paused_reauth" } });
        await audit(ctxLike, { resource: `bulk:${jobId}`, action: "bulk.pause", result: "permission_revoked" });
        return;
      }
    }
    const planned = (t.before as unknown as DirtyChange[]) ?? [];
    const current = await gateway.getProduct(t.productId);
    if (!current) {
      await prisma.bulkJobTarget.update({ where: { id: t.id }, data: { status: "skipped", message: "Product no longer exists" } });
      continue;
    }
    const conflicts = detectConflicts(planned, current);
    const already = conflicts.length === 0 && detectConflicts(planned.map((c) => ({ ...c, before: c.after })), current).length === 0;
    if (already) {
      await prisma.bulkJobTarget.update({ where: { id: t.id }, data: { status: "saved", message: "Already applied" } });
      continue;
    }
    if (conflicts.length) {
      await prisma.bulkJobTarget.update({ where: { id: t.id }, data: { status: "conflicted", message: `${conflicts.length} value(s) changed since the dry run` } });
      continue;
    }
    const steps = planWrites(current, planned);
    const res = await runSteps(gateway.client, steps);
    const ok = res.results.every((r) => r.status === "saved");
    const stale = res.results.some((r) => r.status === "conflicted");
    await prisma.bulkJobTarget.update({
      where: { id: t.id },
      data: { status: ok ? "saved" : stale ? "conflicted" : "failed", message: ok ? null : res.results.map((r) => r.message).filter(Boolean).join("; ") },
    });
    if (ok) {
      await reindexProduct(gateway, t.productId).catch(() => undefined);
      await reassessProduct({ shop: job.shop, gateway }, t.productId).catch(() => undefined);
    }
  }
  const all = await prisma.bulkJobTarget.groupBy({ by: ["status"], where: { jobId }, _count: true });
  const n = (s: string) => all.find((a) => a.status === s)?._count ?? 0;
  const end = await prisma.bulkJob.findUnique({ where: { id: jobId } });
  const status = end?.cancelRequested ? "cancelled" : n("failed") + n("conflicted") > 0 ? (n("saved") > 0 ? "partial" : "failed") : "completed";
  await prisma.bulkJob.update({ where: { id: jobId }, data: { status, saved: n("saved"), failed: n("failed"), skipped: n("skipped") + n("excluded"), conflicted: n("conflicted") } });
  await audit(ctxLike, { resource: `bulk:${jobId}`, action: "bulk.finish", result: status, detail: { saved: n("saved"), failed: n("failed"), conflicted: n("conflicted"), pending: n("pending") } });
}

export async function failureReportCsv(shop: string, jobId: string): Promise<string> {
  const job = await prisma.bulkJob.findFirst({ where: { id: jobId, shop }, include: { targets: { where: { status: { in: ["failed", "conflicted", "excluded", "skipped"] } } } } });
  if (!job) throw new Response("Job not found", { status: 404 });
  const lines = [["product_id", "product", "status", "message"].join(",")];
  for (const t of job.targets) lines.push([t.productId, t.label, t.status, t.message ?? ""].map(csvCell).join(","));
  return lines.join("\r\n") + "\r\n";
}
