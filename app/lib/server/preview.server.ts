// FR-07 Studio side of the preview contract (see docs/preview-contract.md).

import prisma from "../../db.server";
import { FIELDS, publicAllowlist } from "../domain/fields";
import { checkExchange, newCode, hashCode, verifySignedRequest, PREVIEW_CODE_TTL_MS, PREVIEW_SESSION_TTL_MS } from "../domain/preview";
import { variantPhotos } from "../domain/photos";
import { resolveField } from "../domain/templates";
import { displayOrder, resolveSelection } from "../domain/variants";
import type { Channel, FamilyRecord, Gid, ProductRecord } from "../domain/types";
import { requireCap, type StudioContext } from "./context.server";
import { audit } from "./audit.server";

/**
 * Normalized DTC payload. Only explicitly allowlisted public fields; restricted
 * wholesale fields, internal evidence, digests and Admin data never appear.
 * Missing new content is null so the storefront keeps its current behavior.
 */
export function dtcPayload(p: ProductRecord, family: FamilyRecord | undefined, opts: { explicitVariantId?: string | null } = {}) {
  const productAllow = publicAllowlist("product").filter((k) => !FIELDS.find((f) => f.source.kind === "metafield" && (f.source as { key: string }).key === k && f.tab === "wholesale"));
  const variantAllow = publicAllowlist("variant");
  const order = displayOrder(p.variants);
  const selection = resolveSelection(p.variants, p.metafields.preferred_variant ?? null, opts.explicitVariantId ?? null);
  return {
    schema: "bumpa.studio.preview.dtc/1",
    product: {
      id: p.id,
      handle: p.handle,
      title: p.title,
      descriptionHtml: p.descriptionHtml,
      vendor: p.vendor,
      seo: { title: resolveField("seoTitle", p, family).value, description: resolveField("seoDescription", p, family).value },
      fields: Object.fromEntries(
        productAllow.map((k) => {
          const f = FIELDS.find((x) => x.source.kind === "metafield" && (x.source as { key: string }).key === k && x.owner === "product")!;
          return [k, f.familyDefault ? resolveField(f.id, p, family).value : (p.metafields[k] ?? null)];
        }),
      ),
      media: p.media.filter((m) => m.status === "READY").map((m) => ({ id: m.id, url: m.url, alt: m.alt })),
    },
    variants: order.map((v) => ({
      id: v.id,
      title: v.title,
      options: v.options,
      price: v.price,
      availableForSale: v.availableForSale,
      image: v.imageUrl,
      photos: variantPhotos(p, v).map((m) => ({ id: m.id, url: m.url, alt: m.alt })),
      fields: Object.fromEntries(variantAllow.map((k) => [k, v.metafields[k] ?? null])),
    })),
    selection,
  };
}

export async function createPreviewCode(ctx: StudioContext, input: { productId: Gid; variantId: Gid | null; channel: Channel; draft: ProductRecord | null }) {
  requireCap(ctx, input.draft ? "preview.draft" : "preview.public");
  if (input.channel === "wholesale") requireCap(ctx, "wholesale.read");
  const saved = await ctx.gateway.getProduct(input.productId);
  if (!saved) throw new Response("Product not found", { status: 404 });
  const ref = await ctx.gateway.referenceData();
  // Unsaved edits travel server-side only; the code is the only thing in the URL.
  const base = input.draft && input.draft.id === saved.id ? { ...saved, ...input.draft, id: saved.id, variants: saved.variants.map((v) => ({ ...v, ...(input.draft!.variants.find((d) => d.id === v.id) ?? {}), id: v.id })) } : saved;
  const fam = base.metafields.product_family ? ref.families[base.metafields.product_family] : undefined;
  const payload = dtcPayload(base, fam, { explicitVariantId: input.variantId });
  const { code, hash } = newCode();
  await prisma.previewCode.create({
    data: { codeHash: hash, shop: ctx.shop, productId: input.productId, variantId: input.variantId, channel: input.channel, userId: ctx.userId, payload: { kind: input.draft ? "unsaved" : "saved", data: payload }, expiresAt: new Date(Date.now() + PREVIEW_CODE_TTL_MS) },
  });
  await audit(ctx, { resource: input.productId, action: "preview.code", result: "issued", detail: { channel: input.channel, unsaved: !!input.draft } });
  return { code, expiresAt: Date.now() + PREVIEW_CODE_TTL_MS, payload };
}

const seen = async (nonce: string) => {
  try {
    await prisma.usedNonce.create({ data: { nonce } });
    return false;
  } catch {
    return true;
  }
};

/**
 * Server-to-server exchange called by the Next.js preview route. Verifies the
 * HMAC signature, timestamp window and nonce, then atomically consumes the code.
 */
export async function exchangePreviewCode(req: { body: string; path: string; timestamp: number; nonce: string; signature: string }) {
  const secret = process.env.STOREFRONT_SHARED_SECRET;
  if (!secret) return { status: 503 as const, body: { error: "preview_not_configured" } };
  const nonceSeen = await seen(req.nonce);
  const sig = verifySignedRequest(secret, { method: "POST", ...req }, Date.now(), () => nonceSeen);
  if (!sig.ok) return { status: 401 as const, body: { error: sig.reason } };
  let parsed: { code?: string; shop?: string };
  try {
    parsed = JSON.parse(req.body);
  } catch {
    return { status: 400 as const, body: { error: "bad_request" } };
  }
  if (!parsed.code || !parsed.shop) return { status: 400 as const, body: { error: "bad_request" } };
  const hash = hashCode(parsed.code);
  const stored = await prisma.previewCode.findUnique({ where: { codeHash: hash } });
  const check = checkExchange(
    stored ? { ...stored, channel: stored.channel as Channel, payloadId: hash, expiresAt: stored.expiresAt.getTime(), usedAt: stored.usedAt?.getTime() ?? null } : null,
    parsed.shop,
    Date.now(),
  );
  if (!check.ok) return { status: 401 as const, body: { error: check.reason } };
  // Single use: only one concurrent exchange can flip usedAt from null.
  const consumed = await prisma.previewCode.updateMany({ where: { codeHash: hash, usedAt: null }, data: { usedAt: new Date() } });
  if (consumed.count !== 1) return { status: 401 as const, body: { error: "replayed" } };
  return {
    status: 200 as const,
    body: {
      session: { productId: stored!.productId, variantId: stored!.variantId, channel: stored!.channel, expiresAt: Date.now() + PREVIEW_SESSION_TTL_MS },
      payload: stored!.payload,
    },
  };
}
