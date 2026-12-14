import prisma from "../../db.server";
import { contentDigest, decide, reassess, submit, ReviewError, type ReviewRecord } from "../domain/review";
import type { Channel, Gid, ReviewState } from "../domain/types";
import { audit } from "./audit.server";
import { catalogContext, computeAll } from "./catalog.server";
import { requireCap, requireWritable, type StudioContext } from "./context.server";

async function freshState(ctx: Pick<StudioContext, "shop" | "gateway">, productId: Gid) {
  // Always recheck Shopify (including linked entries) at submission and decision time.
  const p = await ctx.gateway.getProduct(productId);
  if (!p) throw new Response("Product not found", { status: 404 });
  const cctx = await catalogContext(ctx.gateway);
  const computed = await computeAll(ctx.shop, p, cctx);
  return { p, ...computed };
}

async function getItem(shop: string, productId: Gid, channel: Channel) {
  return prisma.reviewItem.upsert({
    where: { shop_productId_channel: { shop, productId, channel } },
    create: { shop, productId, channel, state: "incomplete" },
    update: {},
  });
}

function toRecord(i: Awaited<ReturnType<typeof getItem>>): ReviewRecord {
  return { channel: i.channel as Channel, state: i.state as ReviewState, digest: i.digest, rulesVersion: i.rulesVersion, submittedBy: i.submittedBy, decidedBy: i.decidedBy, reason: i.reason };
}

export async function submitForReview(ctx: StudioContext, productId: Gid, channel: Channel) {
  requireWritable(ctx);
  requireCap(ctx, "review.submit");
  if (channel === "wholesale") requireCap(ctx, "wholesale.read");
  const { p, dtc, wholesale } = await freshState(ctx, productId);
  const readiness = channel === "dtc" ? dtc : wholesale;
  if (!readiness) throw new ReviewError("Wholesale is not enabled for this product");
  const item = await getItem(ctx.shop, productId, channel);
  const digest = contentDigest(p, channel);
  const next = submit(toRecord(item), readiness, digest, ctx.userId);
  const changedFields = item.digest && item.digest !== digest ? ["content changed since last review"] : [];
  await prisma.reviewItem.update({
    where: { id: item.id },
    data: { state: next.state, digest, rulesVersion: next.rulesVersion, submittedBy: ctx.userId, submittedAt: new Date(), decidedBy: null, decidedAt: null, reason: null, revision: { increment: 1 }, changedFields, events: { create: { actor: ctx.userId, action: "submit", fromState: item.state, toState: next.state, digest } } },
  });
  await audit(ctx, { resource: productId, action: `review.submit.${channel}`, result: next.state, detail: { digest, rulesVersion: next.rulesVersion } });
  return next;
}

export async function decideReview(ctx: StudioContext, productId: Gid, channel: Channel, decision: "approve" | "request_changes", reason: string | null) {
  requireWritable(ctx);
  requireCap(ctx, "review.decide");
  const { p, dtc, wholesale } = await freshState(ctx, productId);
  const readiness = channel === "dtc" ? dtc : wholesale;
  if (!readiness) throw new ReviewError("Wholesale is not enabled for this product");
  const item = await getItem(ctx.shop, productId, channel);
  const digest = contentDigest(p, channel);
  let next: ReviewRecord;
  try {
    next = decide(toRecord(item), decision, digest, readiness, ctx.userId, reason);
  } catch (e) {
    if (e instanceof ReviewError && /changed after/.test(e.message)) {
      // Stale revision: return it for reassessment instead of approving.
      const back = reassess(toRecord(item), digest, readiness);
      await prisma.reviewItem.update({ where: { id: item.id }, data: { state: back.state, reason: back.reason, events: { create: { actor: ctx.userId, action: "approval_rejected_stale", fromState: item.state, toState: back.state, digest } } } });
      await audit(ctx, { resource: productId, action: `review.approve.${channel}`, result: "rejected_stale" });
    }
    throw e;
  }
  await prisma.reviewItem.update({
    where: { id: item.id },
    data: { state: next.state, decidedBy: ctx.userId, decidedAt: new Date(), reason: next.reason, events: { create: { actor: ctx.userId, action: decision, fromState: item.state, toState: next.state, comment: reason, digest } } },
  });
  await audit(ctx, { resource: productId, action: `review.${decision}.${channel}`, result: next.state });
  return next;
}

/** After any Studio save or native change: invalidate approval if content changed. */
export async function reassessProduct(ctx: Pick<StudioContext, "shop" | "gateway">, productId: Gid) {
  const items = await prisma.reviewItem.findMany({ where: { shop: ctx.shop, productId } });
  const { p, dtc, wholesale } = await freshState(ctx, productId);
  for (const channel of ["dtc", "wholesale"] as Channel[]) {
    const readiness = channel === "dtc" ? dtc : wholesale;
    if (!readiness) continue;
    const item = items.find((i) => i.channel === channel) ?? (await getItem(ctx.shop, productId, channel));
    const digest = contentDigest(p, channel);
    const next = reassess(toRecord(item), digest, readiness);
    if (next.state !== item.state) {
      await prisma.reviewItem.update({ where: { id: item.id }, data: { state: next.state, reason: next.reason, events: { create: { actor: "system", action: "reassess", fromState: item.state, toState: next.state, digest } } } });
    }
  }
}

export async function reviewQueue(ctx: StudioContext, f: { channel?: Channel; brand?: string; state?: string }) {
  requireCap(ctx, "catalog.read");
  const items = await prisma.reviewItem.findMany({
    where: { shop: ctx.shop, ...(f.channel ? { channel: f.channel } : {}), ...(f.state ? { state: f.state } : { state: { in: ["in_review", "ready_for_review", "changes_requested", "approved"] } }) },
    include: { events: { orderBy: { createdAt: "desc" }, take: 3 } },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const index = await prisma.catalogIndex.findMany({ where: { shop: ctx.shop, productId: { in: items.map((i) => i.productId) } } });
  const byId = new Map(index.map((r) => [r.productId, r]));
  return items
    .filter((i) => (i.channel === "wholesale" ? ctx.caps.has("wholesale.read") : true))
    .map((i) => ({ ...i, product: byId.get(i.productId) ?? null }))
    .filter((i) => !f.brand || i.product?.brandId === f.brand);
}
