// After a verified save, notify authorized Next.js cache invalidation
// endpoints with signed, replay-resistant requests. Failures are reported
// separately from the Shopify save status.

import { randomUUID } from "node:crypto";
import prisma from "../../db.server";
import { signRequest } from "../domain/preview";

export interface InvalidationResult {
  endpoint: string;
  ok: boolean;
  status: number | null;
  error?: string;
}

export async function notifyCacheInvalidation(shop: string, productId: string, fetchImpl: typeof fetch = fetch): Promise<InvalidationResult[]> {
  const secret = process.env.STOREFRONT_SHARED_SECRET;
  const settings = await prisma.appSetting.findUnique({ where: { shop } });
  const endpoints = settings?.cacheEndpoints ?? [];
  if (!secret || !endpoints.length) return [];
  const body = JSON.stringify({ shop, productId, event: "product.updated" });
  const results: InvalidationResult[] = [];
  for (const endpoint of endpoints) {
    const url = new URL(endpoint);
    const ts = Date.now();
    const nonce = randomUUID();
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Timestamp": String(ts),
          "X-Studio-Nonce": nonce,
          "X-Studio-Signature": signRequest(secret, "POST", url.pathname, body, ts, nonce),
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
      results.push({ endpoint, ok: res.ok, status: res.status });
    } catch (e) {
      results.push({ endpoint, ok: false, status: null, error: (e as Error).message });
    }
  }
  await prisma.auditLog.create({
    data: { shop, actor: "system", resource: productId, action: "cache.invalidate", result: results.every((r) => r.ok) ? "ok" : "failed", correlationId: randomUUID(), detail: results as unknown as object },
  });
  return results;
}
