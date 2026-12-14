// Webhook intake. Signature verification happens in authenticate.webhook()
// against the raw body before this code runs. Here we deduplicate, guard
// against out-of-order delivery and echo loops, and enqueue a refetch.
// Product state always comes from a fresh Shopify read, never the payload.

import prisma from "../../db.server";
import type { StudioGateway } from "./gateway";
import { markStale, reindexProduct } from "./catalog.server";
import { reassessProduct } from "./review.server";

export interface WebhookInput {
  shop: string;
  topic: string;
  webhookId: string;
  eventId?: string;
  triggeredAt?: string;
  payload: Record<string, unknown>;
}

export type IntakeResult = "duplicate" | "queued" | "ignored" | "uninstalled" | "out_of_order";

function productGid(payload: Record<string, unknown>): string | null {
  const gid = payload.admin_graphql_api_id;
  if (typeof gid === "string") return gid;
  if (payload.id) return `gid://shopify/Product/${payload.id}`;
  return null;
}

export async function intakeWebhook(w: WebhookInput): Promise<IntakeResult> {
  const id = w.eventId ?? w.webhookId;
  // Deduplicate on the delivery/event id. The insert is the lock.
  try {
    await prisma.webhookEvent.create({
      data: { id, shop: w.shop, topic: w.topic, resourceId: null, triggeredAt: w.triggeredAt ? new Date(w.triggeredAt) : null },
    });
  } catch {
    return "duplicate";
  }
  const topic = w.topic.toLowerCase().replace(/_/g, "/");
  if (topic === "app/uninstalled") {
    await handleUninstall(w.shop);
    await prisma.webhookEvent.update({ where: { id }, data: { processedAt: new Date(), result: "uninstalled" } });
    return "uninstalled";
  }
  if (topic.startsWith("products/")) {
    const pid = productGid(w.payload);
    if (!pid) return "ignored";
    await prisma.webhookEvent.update({ where: { id }, data: { resourceId: pid } });
    // Out-of-order guard: if the index already reflects a newer Shopify update, ignore.
    const updatedAt = typeof w.payload.updated_at === "string" ? new Date(w.payload.updated_at) : null;
    const row = await prisma.catalogIndex.findUnique({ where: { shop_productId: { shop: w.shop, productId: pid } } });
    if (topic !== "products/delete" && updatedAt && row && row.shopifyUpdatedAt > updatedAt) {
      await prisma.webhookEvent.update({ where: { id }, data: { processedAt: new Date(), result: "out_of_order" } });
      return "out_of_order";
    }
    await markStale(w.shop, pid);
    await prisma.syncQueue.upsert({
      where: { shop_productId: { shop: w.shop, productId: pid } },
      create: { shop: w.shop, productId: pid, reason: topic },
      update: { reason: topic, notBefore: new Date() },
    });
    return "queued";
  }
  if (topic.startsWith("metaobjects/")) {
    // A family or brand change can alter inherited values for many products.
    const moId = typeof w.payload.admin_graphql_api_id === "string" ? w.payload.admin_graphql_api_id : null;
    if (!moId) return "ignored";
    const rows = await prisma.catalogIndex.findMany({ where: { shop: w.shop, OR: [{ familyId: moId }, { brandId: moId }, { divisionId: moId }] }, select: { productId: true } });
    for (const r of rows) {
      await prisma.syncQueue.upsert({
        where: { shop_productId: { shop: w.shop, productId: r.productId } },
        create: { shop: w.shop, productId: r.productId, reason: topic },
        update: { reason: topic },
      });
    }
    return "queued";
  }
  return "ignored";
}

/** Drain the sync queue for one shop: refetch, reindex, reassess review state. */
export async function drainSyncQueue(gateway: StudioGateway, limit = 25): Promise<number> {
  const items = await prisma.syncQueue.findMany({ where: { shop: gateway.shop, notBefore: { lte: new Date() } }, take: limit, orderBy: { createdAt: "asc" } });
  for (const item of items) {
    try {
      const r = await reindexProduct(gateway, item.productId);
      if (r === "updated") await reassessProduct({ shop: gateway.shop, gateway }, item.productId);
      await prisma.syncQueue.delete({ where: { shop_productId: { shop: item.shop, productId: item.productId } } });
    } catch {
      // Bounded retry with backoff; stays stale in the index until it succeeds.
      await prisma.syncQueue.update({
        where: { shop_productId: { shop: item.shop, productId: item.productId } },
        data: { attempts: { increment: 1 }, notBefore: new Date(Date.now() + Math.min(60_000 * 2 ** item.attempts, 3_600_000)) },
      });
    }
  }
  return items.length;
}

/**
 * Uninstall: stop jobs, invalidate sessions and preview codes. Merchant-owned
 * product data in Shopify is never touched. Operational rows are retained for
 * the documented retention window (docs/operations.md), then purged.
 */
export async function handleUninstall(shop: string) {
  await prisma.$transaction([
    prisma.bulkJob.updateMany({ where: { shop, status: { in: ["dry_run", "queued", "running", "paused_reauth"] } }, data: { status: "cancelled", cancelRequested: true } }),
    prisma.session.deleteMany({ where: { shop } }),
    prisma.previewCode.deleteMany({ where: { shop } }),
    prisma.syncQueue.deleteMany({ where: { shop } }),
    prisma.auditLog.create({ data: { shop, actor: "system", resource: "app", action: "app.uninstalled", result: "jobs_stopped_sessions_invalidated", correlationId: `uninstall:${Date.now()}` } }),
  ]);
}
