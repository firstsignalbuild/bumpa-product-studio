// Product editor service: load, validate, conflict-check, save with
// confirmation, retry unresolved steps, compensating restore, create draft.

import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import prisma from "../../db.server";
import { runSteps, type StepResult } from "../domain/executor";
import { FIELD_BY_ID, FIELDS, type FieldDef } from "../domain/fields";
import type { Capability } from "../domain/roles";
import { detectConflicts, liveImpact, planRestore, planWrites, type Conflict, type DirtyChange, type WriteStep } from "../domain/writePlan";
import { parseMoney, sanitizeRichText, validateBarcode, validateChoice, validateSku, validateWholesalePacks, type FieldError } from "../domain/validation";
import { validateGallery, validateMainPhoto } from "../domain/photos";
import { validatePreferredVariant } from "../domain/variants";
import type { Gid, ProductRecord } from "../domain/types";
import { audit } from "./audit.server";
import { catalogContext, computeAll, reindexProduct } from "./catalog.server";
import { requireCap, requireWritable, rolesFor, type StudioContext } from "./context.server";
import { capabilitiesFor } from "../domain/roles";
import { reassessProduct } from "./review.server";
import { notifyCacheInvalidation } from "./cache.server";

export async function provisionedKeys(ctx: StudioContext): Promise<Set<string>> {
  if (ctx.mode === "demo") {
    // Demo assumes the proposed new definitions were approved and created (labeled in the UI).
    return new Set(FIELDS.filter((f) => f.source.kind === "metafield").map((f) => `${f.owner}:${(f.source as { key: string }).key}`));
  }
  const defs = await ctx.gateway.definitions();
  return new Set(defs.metafields.map((d) => `${d.owner}:${d.key}`));
}

export function isProvisioned(f: FieldDef, keys: Set<string>): boolean {
  if (f.source.kind !== "metafield") return true;
  return keys.has(`${f.owner === "family" ? "product" : f.owner}:${f.source.key}`);
}

export async function loadEditor(ctx: StudioContext, productId: Gid) {
  requireCap(ctx, "catalog.read");
  const product = await ctx.gateway.getProduct(productId);
  if (!product) return null;
  const cctx = await catalogContext(ctx.gateway);
  const computed = await computeAll(ctx.shop, product, cctx);
  const [reviews, safety, placements, warnings, provisioned] = await Promise.all([
    prisma.reviewItem.findMany({ where: { shop: ctx.shop, productId }, include: { events: { orderBy: { createdAt: "desc" }, take: 10 } } }),
    ctx.caps.has("safety.edit") || ctx.caps.has("review.decide") ? prisma.safetyVerification.findUnique({ where: { shop_productId: { shop: ctx.shop, productId } } }) : null,
    prisma.placementDraft.findMany({ where: { shop: ctx.shop, productId }, orderBy: { position: "asc" } }),
    prisma.warningEntry.findMany({ where: { shop: ctx.shop, approved: true }, orderBy: { code: "asc" } }),
    provisionedKeys(ctx),
  ]);
  return { product: redactForUser(ctx, product), cctx, ...computed, reviews, safety, placements, warnings, provisioned: [...provisioned] };
}

/** Strip values the user may not see (pricing for viewers and merchandisers, restricted wholesale fields). */
export function redactForUser(ctx: Pick<StudioContext, "caps">, p: ProductRecord): ProductRecord {
  const copy = structuredClone(p);
  if (!ctx.caps.has("wholesale.read")) {
    // Every wholesale-tab value (case terms included) is hidden, not only the restricted ones.
    for (const f of FIELDS) if ((f.audience === "restricted" || f.tab === "wholesale") && f.source.kind === "metafield") delete copy.metafields[f.source.key];
  }
  if (!ctx.caps.has("pricing.read") && !ctx.caps.has("pricing.edit")) {
    // Base price is public on the storefront, so it stays visible; compare-at stays hidden from non-pricing roles.
    copy.variants = copy.variants.map((v) => ({ ...v, compareAtPrice: null }));
  }
  delete copy.metafieldDigests;
  copy.variants = copy.variants.map(({ metafieldDigests: _d, ...v }) => v);
  return copy;
}

export interface SaveRequest {
  changes: DirtyChange[];
  confirmLive: boolean;
  /** Conflict resolutions: key `${ownerId}|${fieldId}` -> keep the current Shopify value, or overwrite it. */
  resolutions?: Record<string, "keep_current" | "overwrite">;
}

export type SaveResponse =
  | { kind: "invalid"; errors: FieldError[] }
  | { kind: "conflicts"; conflicts: Conflict[] }
  | { kind: "confirm"; impact: "live" | "potentially_live"; changes: DirtyChange[] }
  | { kind: "nothing_to_save" }
  | { kind: "result"; operationId: string; status: string; results: StepResult[]; changes: DirtyChange[]; simulated: boolean };

function capFor(f: FieldDef): Capability {
  return f.editCapability ?? "content.edit";
}

export function validateChanges(product: ProductRecord, changes: DirtyChange[], approvedWarnings: string[]): FieldError[] {
  const errors: FieldError[] = [];
  const pmf = { ...product.metafields };
  for (const c of changes) {
    const f = FIELD_BY_ID[c.fieldId];
    const err = (message: string) => errors.push({ field: c.fieldId, message, ownerId: c.ownerId, rowLabel: c.ownerLabel });
    if (!f) {
      err("Unknown field");
      continue;
    }
    if (f.readOnly || f.source.kind === "app_db") err(`${f.label} cannot be edited here`);
    const isVariant = c.ownerId !== product.id;
    if (isVariant !== (f.owner === "variant")) err(`${f.label} does not belong to this record`);
    if (isVariant && !product.variants.some((v) => v.id === c.ownerId)) err("Variant does not belong to this product");
    const v = c.after;
    if (v === null) {
      if (c.fieldId === "title") err("Title is required");
      if (c.fieldId === "price") err("Price is required");
      if (c.fieldId === "variant_image") err(validateMainPhoto(product.media, null)!);
      continue;
    }
    if (c.fieldId === "price") {
      const p = parseMoney(v);
      if (!p.ok) err(p.error);
    } else if (c.fieldId === "barcode") {
      const b = validateBarcode(v);
      if (!b.ok) err(b.error);
    } else if (c.fieldId === "sku") {
      const s = validateSku(v);
      if (!s.ok) err(s.error);
    } else if (c.fieldId === "variant_image") {
      const e = validateMainPhoto(product.media, v);
      if (e) err(e);
    } else if (c.fieldId === "gallery") {
      const e = validateGallery(product.media, v, product.variants.find((x) => x.id === c.ownerId)?.metafields.gallery);
      if (e) err(e);
    }
    const choiceErr = validateChoice(v, f.choices, f.label);
    if (choiceErr) err(choiceErr);
    if (f.type === "number_integer" && !/^\d+$/.test(v)) err(`${f.label} must be a whole number`);
    if (f.type === "boolean" && v !== "true" && v !== "false") err(`${f.label} must be yes or no`);
    if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) err(`${f.label} must be a date`);
    if (f.type === "color" && !/^#[0-9a-fA-F]{6}$/.test(v)) err(`${f.label} must be a hex color like #FFAA00`);
    if (f.type.startsWith("list.")) {
      try {
        const arr = JSON.parse(v);
        if (!Array.isArray(arr)) err(`${f.label} must be a list`);
        else {
          if (new Set(arr).size !== arr.length) err(`${f.label} contains duplicates`);
          if (f.type === "list.product_reference" && arr.includes(product.id)) err(`${f.label} cannot link the product to itself`);
        }
      } catch {
        err(`${f.label} must be a list`);
      }
    }
    if (c.fieldId === "safety_warning") {
      // Phase 1: only text assembled from approved library entries is accepted. Never free text, never generated.
      const parts = v.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
      if (!parts.every((p) => approvedWarnings.includes(p))) err("Warnings can only be chosen from the approved warning library");
    }
    if (c.fieldId === "preferred_variant") {
      const e = validatePreferredVariant(product.variants, v);
      if (e) err(e);
    }
    if (f.source.kind === "metafield" && !isVariant) pmf[f.source.key] = v;
  }
  for (const e of validateWholesalePacks(pmf.case_quantity ?? null, pmf.inner_pack ?? null)) {
    if (changes.some((c) => c.fieldId === e.field || c.fieldId === "case_quantity" || c.fieldId === "inner_pack")) errors.push({ ...e, ownerId: product.id });
  }
  return errors;
}

function normalizeChange(c: DirtyChange): DirtyChange {
  if (c.fieldId === "descriptionHtml" && c.after) return { ...c, after: sanitizeRichText(c.after) };
  if (c.fieldId === "price" && c.after) {
    const p = parseMoney(c.after);
    if (p.ok) return { ...c, after: p.value };
  }
  return c;
}

export async function saveProduct(ctx: StudioContext, productId: Gid, req: SaveRequest): Promise<SaveResponse> {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  for (const c of req.changes) {
    const f = FIELD_BY_ID[c.fieldId];
    if (f) requireCap(ctx, capFor(f));
  }
  // Re-read touched native values before saving.
  const current = await ctx.gateway.getProduct(productId);
  if (!current) return { kind: "invalid", errors: [{ field: "product", message: "Product no longer exists in Shopify" }] };

  const provisioned = await provisionedKeys(ctx);
  const warnings = (await prisma.warningEntry.findMany({ where: { shop: ctx.shop, approved: true } })).map((w) => w.text);
  let changes = req.changes.map(normalizeChange);
  const errors = validateChanges(current, changes, warnings);
  for (const c of changes) {
    const f = FIELD_BY_ID[c.fieldId];
    if (f && !isProvisioned(f, provisioned)) errors.push({ field: c.fieldId, message: `${f.label} needs its custom.${(f.source as { key: string }).key} definition before it can be saved`, ownerId: c.ownerId });
  }
  if (errors.length) return { kind: "invalid", errors };

  const conflicts = detectConflicts(changes, current);
  const unresolved = conflicts.filter((k) => !req.resolutions?.[`${k.ownerId}|${k.fieldId}`]);
  if (unresolved.length) return { kind: "conflicts", conflicts: unresolved };
  changes = changes.filter((c) => req.resolutions?.[`${c.ownerId}|${c.fieldId}`] !== "keep_current");
  if (!changes.length) return { kind: "nothing_to_save" };

  const impact = liveImpact(current);
  if (impact !== "not_live" && !req.confirmLive) return { kind: "confirm", impact, changes };

  const steps = planWrites(current, changes);
  return execute(ctx, productId, "save", steps, changes);
}

async function execute(ctx: StudioContext, productId: Gid, kind: "save" | "restore", steps: WriteStep[], changes: DirtyChange[], alreadySaved?: Set<string>, existingId?: string): Promise<SaveResponse> {
  const op = existingId
    ? await prisma.writeOperation.update({ where: { id: existingId }, data: { status: "running" } })
    : await prisma.writeOperation.create({ data: { shop: ctx.shop, actor: ctx.userId, productId, kind, status: "running", steps: steps as unknown as Prisma.InputJsonValue } });
  const summary = await runSteps(ctx.gateway.client, steps, {
    alreadySaved,
    verify: async (step) => {
      const p = await ctx.gateway.getProduct(productId);
      if (!p) return false;
      return detectConflicts(step.changes.map((c) => ({ ...c, before: c.after })), p).length === 0 && verifyApplied(p, step);
    },
    // Recheck the initiating user's Studio privileges before each step.
    authorize: async (step) => {
      if (ctx.mode === "demo") return true;
      const caps = capabilitiesFor(await rolesFor(ctx.shop, ctx.userId));
      return step.changes.every((c) => caps.has(capFor(FIELD_BY_ID[c.fieldId])));
    },
  });
  const prior = existingId ? ((await prisma.writeOperation.findUnique({ where: { id: existingId } }))?.results as unknown as StepResult[]) : [];
  const merged = [...(prior ?? []).filter((r) => !summary.results.some((s) => s.stepId === r.stepId)), ...summary.results];
  const savedIds = new Set(merged.filter((r) => r.status === "saved").map((r) => r.stepId));
  const status = savedIds.size === steps.length ? "saved" : savedIds.size === 0 ? "failed" : "partial";
  await prisma.writeOperation.update({ where: { id: op.id }, data: { status, results: merged as unknown as Prisma.InputJsonValue } });
  await audit(ctx, {
    resource: productId,
    action: kind === "restore" ? "product.restore" : existingId ? "product.save.retry" : "product.save",
    changedKeys: [...new Set(changes.map((c) => c.fieldId))],
    result: status,
    detail: { operationId: op.id, steps: merged.map((r) => ({ id: r.stepId, status: r.status, attempts: r.attempts })) },
  });
  // Refresh Studio state after a verified save, then notify storefront caches.
  if (savedIds.size) {
    await reindexProduct(ctx.gateway, productId).catch(() => undefined);
    await reassessProduct(ctx, productId).catch(() => undefined);
    await notifyCacheInvalidation(ctx.shop, productId).catch(() => undefined);
  }
  return { kind: "result", operationId: op.id, status, results: merged, changes, simulated: ctx.mode === "demo" };
}

function verifyApplied(p: ProductRecord, step: WriteStep): boolean {
  return detectConflicts(step.changes.map((c) => ({ ...c, before: c.after })), p).length === 0;
}

/** Retry only unresolved steps of an earlier operation (A11). */
export async function retryOperation(ctx: StudioContext, operationId: string): Promise<SaveResponse> {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const op = await prisma.writeOperation.findFirst({ where: { id: operationId, shop: ctx.shop } });
  if (!op || !op.productId) throw new Response("Operation not found", { status: 404 });
  if (op.actor !== ctx.userId) requireCap(ctx, "bulk.run");
  const steps = op.steps as unknown as WriteStep[];
  const results = op.results as unknown as StepResult[];
  const saved = new Set(results.filter((r) => r.status === "saved").map((r) => r.stepId));
  // Re-read uncertain/failed targets before retrying: drop changes that already landed.
  const current = await ctx.gateway.getProduct(op.productId);
  if (!current) throw new Response("Product no longer exists", { status: 404 });
  for (const s of steps) if (!saved.has(s.id) && verifyApplied(current, s)) saved.add(s.id);
  return execute(ctx, op.productId, "save", steps, steps.flatMap((s) => s.changes), saved, op.id);
}

/** Compensating restore from before-values where current values still match the job output. */
export async function restoreOperation(ctx: StudioContext, operationId: string, confirmLive: boolean) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const op = await prisma.writeOperation.findFirst({ where: { id: operationId, shop: ctx.shop } });
  if (!op || !op.productId) throw new Response("Operation not found", { status: 404 });
  const results = op.results as unknown as StepResult[];
  const saved = new Set(results.filter((r) => r.status === "saved").map((r) => r.stepId));
  const committed = (op.steps as unknown as WriteStep[]).filter((s) => saved.has(s.id)).flatMap((s) => s.changes);
  const current = await ctx.gateway.getProduct(op.productId);
  if (!current) throw new Response("Product no longer exists", { status: 404 });
  const { steps, skipped } = planRestore(current, committed);
  const impact = liveImpact(current);
  if (impact !== "not_live" && !confirmLive) return { kind: "confirm" as const, impact, changes: steps.flatMap((s) => s.changes), skipped };
  const res = await execute(ctx, op.productId, "restore", steps, steps.flatMap((s) => s.changes));
  return { ...res, skipped };
}

/** FR-02 / A02: create a Shopify draft once per idempotency key. Never publishes. */
export async function createDraft(ctx: StudioContext, title: string, familyId: Gid, idempotencyKey: string) {
  requireWritable(ctx);
  requireCap(ctx, "draft.create");
  const errors: FieldError[] = [];
  if (!title.trim()) errors.push({ field: "title", message: "Title is required" });
  const ref = await ctx.gateway.referenceData();
  if (!ref.families[familyId]) errors.push({ field: "product_family", message: "Choose a product family" });
  if (errors.length) return { kind: "invalid" as const, errors };
  const opId = `draft_${createHash("sha256").update(`${ctx.shop}|${ctx.userId}|${idempotencyKey}`).digest("hex").slice(0, 32)}`;
  // Claim the key first; a duplicate submission finds the claim and returns the original result.
  try {
    await prisma.writeOperation.create({ data: { id: opId, shop: ctx.shop, actor: ctx.userId, kind: "create_draft", status: "running", steps: { title, familyId } } });
  } catch {
    for (let i = 0; i < 20; i++) {
      const existing = await prisma.writeOperation.findUnique({ where: { id: opId } });
      if (existing?.productId) return { kind: "created" as const, productId: existing.productId, duplicateSubmission: true };
      if (existing?.status === "failed") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    return { kind: "invalid" as const, errors: [{ field: "title", message: "This draft is still being created. Refresh in a moment." }] };
  }
  const r = await ctx.gateway.createDraft(title, familyId, opId);
  if ("error" in r) {
    await prisma.writeOperation.update({ where: { id: opId }, data: { status: "failed", results: [{ error: r.error }] } });
    return { kind: "invalid" as const, errors: [{ field: "title", message: r.error }] };
  }
  await prisma.writeOperation.update({ where: { id: opId }, data: { status: "saved", productId: r.id } });
  await audit(ctx, { resource: r.id, action: "product.create_draft", changedKeys: ["title", "product_family"], result: "saved" });
  await reindexProduct(ctx.gateway, r.id).catch(() => undefined);
  return { kind: "created" as const, productId: r.id, duplicateSubmission: false };
}

export async function recordSafetyVerification(
  ctx: StudioContext,
  productId: Gid,
  input: { reviewer: string; sourceReference: string; evidenceNote: string | null; noWarningApplicable: boolean; verifiedAt: string },
) {
  requireWritable(ctx);
  requireCap(ctx, "safety.edit");
  if (!input.reviewer.trim() || !input.sourceReference.trim()) throw new Response("Reviewer and source reference are required", { status: 400 });
  const data = { reviewer: input.reviewer.trim(), sourceReference: input.sourceReference.trim(), evidenceNote: input.evidenceNote, noWarningApplicable: input.noWarningApplicable, verifiedAt: new Date(input.verifiedAt) };
  await prisma.safetyVerification.upsert({ where: { shop_productId: { shop: ctx.shop, productId } }, create: { shop: ctx.shop, productId, ...data }, update: data });
  await audit(ctx, { resource: productId, action: "safety.verify", changedKeys: ["safety_verification"], result: "saved" });
  await reindexProduct(ctx.gateway, productId).catch(() => undefined);
  await reassessProduct(ctx, productId).catch(() => undefined);
}

export async function clearSafetyVerification(ctx: StudioContext, productId: Gid) {
  requireWritable(ctx);
  requireCap(ctx, "safety.edit");
  await prisma.safetyVerification.deleteMany({ where: { shop: ctx.shop, productId } });
  await audit(ctx, { resource: productId, action: "safety.clear", changedKeys: ["safety_verification"], result: "saved" });
  await reindexProduct(ctx.gateway, productId).catch(() => undefined);
  await reassessProduct(ctx, productId).catch(() => undefined);
}

export async function savePlacements(ctx: StudioContext, productId: Gid, placements: { role: string; mediaId: string }[]) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const product = await ctx.gateway.getProduct(productId);
  if (!product) throw new Response("Product not found", { status: 404 });
  const ids = new Set(product.media.map((m) => m.id));
  if (placements.some((p) => !ids.has(p.mediaId))) throw new Response("Media does not belong to this product", { status: 400 });
  // Detach-only semantics: removing a placement never deletes the file or reorders the native gallery.
  await prisma.$transaction([
    prisma.placementDraft.deleteMany({ where: { shop: ctx.shop, productId } }),
    prisma.placementDraft.createMany({ data: placements.map((p, i) => ({ shop: ctx.shop, productId, role: p.role, mediaId: p.mediaId, position: i })) }),
  ]);
  await audit(ctx, { resource: productId, action: "media.placements", changedKeys: ["media_placements"], result: "saved" });
  await reindexProduct(ctx.gateway, productId).catch(() => undefined);
}
