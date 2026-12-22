// Media uploads and detaching (FR media, A07).
// Upload: the browser posts the file straight to a Shopify staged target, then
// Studio creates the file and attaches it to the product by reference.
// - Each upload has an idempotency key; a retry never creates a second file.
// - A file Shopify fails to process is never attached and earns no readiness credit.
// - Detach removes this product's reference only. Studio never deletes files,
//   so a photo shared with other products stays available there.

import { createHash } from "node:crypto";
import prisma from "../../db.server";
import { TransportError } from "../domain/executor";
import { parseGallery } from "../domain/photos";
import type { Gid } from "../domain/types";
import { FILE_CREATE, FILE_REFERENCES, FILE_STATUS_QUERY, FILES_BY_NAME, STAGED_UPLOADS_CREATE } from "../shopify/operations";
import { audit } from "./audit.server";
import { requireCap, requireWritable, type StudioContext } from "./context.server";
import { reindexProduct } from "./catalog.server";
import { reassessProduct } from "./review.server";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export interface UploadRequest {
  filename: string;
  mimeType: string;
  fileSize: number;
}

export function validateUpload(u: UploadRequest): string | null {
  if (!IMAGE_TYPES.includes(u.mimeType)) return "Upload a JPG, PNG, WebP or GIF image";
  if (!(u.fileSize > 0) || u.fileSize > MAX_IMAGE_BYTES) return "Images must be smaller than 20 MB";
  if (!u.filename.trim()) return "The file needs a name";
  return null;
}

export async function stageUpload(ctx: StudioContext, productId: Gid, u: UploadRequest) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const err = validateUpload(u);
  if (err) return { ok: false as const, error: err };
  const r = await ctx.gateway.client.request(STAGED_UPLOADS_CREATE, {
    input: [{ filename: u.filename, mimeType: u.mimeType, fileSize: String(u.fileSize), resource: "IMAGE", httpMethod: "POST" }],
  });
  const payload = r.data?.stagedUploadsCreate as { stagedTargets?: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[]; userErrors?: { message: string }[] } | undefined;
  const errors = [...(r.errors ?? []), ...(payload?.userErrors ?? [])];
  if (errors.length || !payload?.stagedTargets?.[0]) return { ok: false as const, error: errors.map((e) => e.message).join("; ") || "Shopify did not return an upload target" };
  await audit(ctx, { resource: productId, action: "media.stage", result: "staged", detail: { filename: u.filename, bytes: u.fileSize } });
  return { ok: true as const, target: payload.stagedTargets[0] };
}

type UploadState = { fileId?: string; message?: string; attempt?: number };

const uploadOpId = (ctx: StudioContext, key: string) => `upload_${createHash("sha256").update(`${ctx.shop}|${ctx.userId}|${key}`).digest("hex").slice(0, 32)}`;

/** Create the file from the staged resource and attach it. Safe to call again with the same key. */
export async function attachUpload(ctx: StudioContext, productId: Gid, input: { resourceUrl: string; filename: string; alt: string | null; key: string }) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const id = uploadOpId(ctx, input.key);
  let op = await prisma.writeOperation.findUnique({ where: { id } });
  if (op?.status === "saved") return { ok: true as const, status: "saved", fileId: (op.results as UploadState).fileId, duplicateSubmission: true };
  if (!op) op = await prisma.writeOperation.create({ data: { id, shop: ctx.shop, actor: ctx.userId, productId, kind: "media_upload", status: "running", steps: { filename: input.filename }, results: {} } });
  else await prisma.writeOperation.update({ where: { id }, data: { status: "running" } });

  const state: UploadState = { ...((op.results as UploadState) ?? {}) };
  // Unique per upload attempt so an uncertain create can be found again instead of repeated.
  // A file Shopify failed to process bumps the attempt, so the re-upload is a new file.
  const shopifyName = `${id.slice(7, 19)}-${state.attempt ?? 0}-${input.filename}`.slice(0, 200);
  const finish = async (status: "saved" | "failed" | "uncertain", message?: string) => {
    await prisma.writeOperation.update({ where: { id }, data: { status, results: { ...state, message } } });
    await audit(ctx, { resource: productId, action: "media.upload", changedKeys: ["media"], result: status, detail: { operationId: id, fileId: state.fileId ?? null, message } });
    return { ok: status === "saved", status, fileId: state.fileId, error: message, operationId: id, duplicateSubmission: false };
  };

  try {
    if (!state.fileId) {
      // A previous attempt may have created the file before its response was lost.
      const found = await ctx.gateway.client.request(FILES_BY_NAME, { query: `filename:"${shopifyName}"` });
      const prior = (found.data?.files as { nodes: { id: string }[] } | undefined)?.nodes?.[0];
      if (prior) state.fileId = prior.id;
    }
    if (!state.fileId) {
      const r = await ctx.gateway.client.request(FILE_CREATE, { files: [{ originalSource: input.resourceUrl, filename: shopifyName, alt: input.alt ?? undefined, contentType: "IMAGE" }] });
      const p = r.data?.fileCreate as { files?: { id: string }[]; userErrors?: { message: string }[] } | undefined;
      const errs = [...(r.errors ?? []), ...(p?.userErrors ?? [])];
      if (errs.length || !p?.files?.[0]) return finish("failed", errs.map((e) => e.message).join("; ") || "Shopify did not create the file");
      state.fileId = p.files[0].id;
      await prisma.writeOperation.update({ where: { id }, data: { results: { ...state } } });
    }
    const st = await ctx.gateway.client.request(FILE_STATUS_QUERY, { id: state.fileId });
    const fileStatus = (st.data?.node as { fileStatus?: string } | null)?.fileStatus;
    if (fileStatus === "FAILED") {
      // Never attach a failed file; the next retry starts with a fresh file.
      state.fileId = undefined;
      state.attempt = (state.attempt ?? 0) + 1;
      return finish("failed", "Shopify could not process this image. Upload it again or choose another file.");
    }
    const a = await ctx.gateway.client.request(FILE_REFERENCES, { files: [{ id: state.fileId, referencesToAdd: [productId] }] });
    const ae = [...(a.errors ?? []), ...((a.data?.fileUpdate as { userErrors?: { message: string }[] } | undefined)?.userErrors ?? [])];
    if (ae.length) return finish("failed", ae.map((e) => e.message).join("; "));
  } catch (e) {
    if (e instanceof TransportError) return finish("uncertain", "The connection dropped. Retry to check what Shopify saved; nothing will be created twice.");
    throw e;
  }
  const res = await finish("saved");
  await reindexProduct(ctx.gateway, productId).catch(() => undefined);
  await reassessProduct(ctx, productId).catch(() => undefined);
  return res;
}

/**
 * Remove this product's reference to a file. The file itself is never deleted.
 * A photo in a variant's gallery must leave the gallery first: the metafield
 * would otherwise keep showing it on the storefront after it left the product.
 */
export async function detachMedia(ctx: StudioContext, productId: Gid, mediaId: Gid) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const product = await ctx.gateway.getProduct(productId);
  const usedBy = (product?.variants ?? []).filter((v) => parseGallery(v.metafields.gallery).includes(mediaId)).map((v) => v.title);
  if (usedBy.length) {
    const names = usedBy.slice(0, 3).join(", ") + (usedBy.length > 3 ? ` and ${usedBy.length - 3} more` : "");
    return { ok: false as const, error: `This photo is an extra photo on ${names}. Remove it there first (Variants tab, Photos column).` };
  }
  const r = await ctx.gateway.client.request(FILE_REFERENCES, { files: [{ id: mediaId, referencesToRemove: [productId] }] });
  const errs = [...(r.errors ?? []), ...((r.data?.fileUpdate as { userErrors?: { message: string }[] } | undefined)?.userErrors ?? [])];
  await prisma.placementDraft.deleteMany({ where: { shop: ctx.shop, productId, mediaId } });
  await audit(ctx, { resource: productId, action: "media.detach", changedKeys: ["media"], result: errs.length ? "failed" : "saved", detail: { mediaId } });
  if (errs.length) return { ok: false as const, error: errs.map((e) => e.message).join("; ") };
  await reindexProduct(ctx.gateway, productId).catch(() => undefined);
  await reassessProduct(ctx, productId).catch(() => undefined);
  return { ok: true as const };
}
