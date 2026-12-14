// JSON endpoint for the native Admin UI extensions (product block, product
// action, variant block). Requests carry a Shopify session token; the same
// role checks as the app apply. Responses never include restricted fields.

import type { LoaderFunctionArgs } from "react-router";
import { getStudioContext, isDemoMode, requireCap } from "../lib/server/context.server";
import { catalogContext, computeAll } from "../lib/server/catalog.server";
import { topIssues } from "../lib/domain/readiness";
import prisma from "../db.server";
import { REVIEW_LABELS } from "../lib/domain/reviewLabels";
import type { ReviewState } from "../lib/domain/types";

async function withCors(request: Request, res: Response): Promise<Response> {
  if (isDemoMode()) return res;
  const { authenticate } = await import("../shopify.server");
  const { cors } = await authenticate.admin(request);
  return cors(res);
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  try {
    const ctx = await getStudioContext(request);
    requireCap(ctx, "catalog.read");
    const url = new URL(request.url);
    const productId = url.searchParams.get("productId");
    const variantId = url.searchParams.get("variantId");
    if (!productId?.startsWith("gid://shopify/Product/")) return withCors(request, Response.json({ error: "productId must be a Product GID" }, { status: 400 }));
    const p = await ctx.gateway.getProduct(productId);
    if (!p) return withCors(request, Response.json({ error: "not_found" }, { status: 404 }));
    if (variantId && !p.variants.some((v) => v.id === variantId)) return withCors(request, Response.json({ error: "Variant does not belong to this product" }, { status: 400 }));
    const cctx = await catalogContext(ctx.gateway);
    const { dtc, wholesale } = await computeAll(ctx.shop, p, cctx);
    const reviews = await prisma.reviewItem.findMany({ where: { shop: ctx.shop, productId } });
    const state = (ch: string) => REVIEW_LABELS[(reviews.find((r) => r.channel === ch)?.state ?? "incomplete") as ReviewState];
    const variantIssues = variantId ? dtc.checks.filter((c) => c.ownerId === variantId && c.result !== "pass").map((c) => c.label) : [];
    const appPath = `/app/products/${encodeURIComponent(productId)}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ""}`;
    return withCors(
      request,
      Response.json(
        {
          productId,
          variantId,
          shopifyStatus: p.status,
          channels: [
            { channel: "dtc", score: dtc.display, eligible: dtc.eligible, blockers: dtc.blockers.length, review: state("dtc") },
            ...(wholesale && ctx.caps.has("wholesale.read") ? [{ channel: "wholesale", score: wholesale.display, eligible: wholesale.eligible, blockers: wholesale.blockers.length, review: state("wholesale") }] : []),
          ],
          topIssues: topIssues(dtc, 3),
          variantIssues,
          checkedAt: new Date().toISOString(),
          appPath,
        },
        { headers: { "Cache-Control": "private, no-store" } },
      ),
    );
  } catch (e) {
    if (e instanceof Response && e.status === 403) {
      return withCors(request, Response.json({ error: "permission_denied", message: "Ask a Product Studio administrator for a role. Open the app for details." }, { status: 403 }));
    }
    throw e;
  }
};
