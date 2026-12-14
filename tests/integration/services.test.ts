// Integration tests: real Postgres (studio_test) + the in-memory demo gateway.
// These exercise the server services end to end. They are SIMULATED Shopify
// writes, not live writes, and the release report labels them that way.

import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import prisma from "../../app/db.server";
import { capabilitiesFor, type Role } from "../../app/lib/domain/roles";
import { signRequest } from "../../app/lib/domain/preview";
import { contentDigest } from "../../app/lib/domain/review";
import type { DirtyChange } from "../../app/lib/domain/writePlan";
import type { StudioContext } from "../../app/lib/server/context.server";
import { demoGateway, demoStore, DEMO_SHOP, injectFailure, resetDemoStore, simulateNativeEdit } from "../../app/lib/server/demoGateway.server";
import { saveProduct, retryOperation, restoreOperation, createDraft, redactForUser } from "../../app/lib/server/products.server";
import { submitForReview, decideReview } from "../../app/lib/server/review.server";
import { intakeWebhook, drainSyncQueue, handleUninstall } from "../../app/lib/server/webhooks.server";
import { createPreviewCode, exchangePreviewCode } from "../../app/lib/server/preview.server";
import { createDryRun, confirmJob, processJob, retryJob } from "../../app/lib/server/bulk.server";
import { rebuildIndex, queryCatalog, countViews, allMatchingIds } from "../../app/lib/server/catalog.server";
import { POCKET_BIPPITS_ID } from "../../fixtures/devstore";

const ALL: Role[] = ["merchandiser", "catalog_manager", "reviewer", "wholesale_editor", "administrator"];

function makeCtx(roles: Role[] = ALL, userId = "user-1"): StudioContext {
  return {
    mode: "demo",
    shop: DEMO_SHOP,
    userId,
    userName: userId,
    roles,
    caps: capabilitiesFor(roles),
    gateway: demoGateway(),
    correlationId: randomUUID(),
    readOnly: { on: false, reason: null },
  };
}

const Z = "gid://shopify/Product/fixture-1";
const ZV1 = "gid://shopify/ProductVariant/fixture-1-1";
const ORBIX = "gid://shopify/Product/fixture-2";
const change = (ownerId: string, fieldId: string, before: string | null, after: string | null): DirtyChange => ({ ownerId, ownerLabel: ownerId, fieldId, before, after });

async function wipe() {
  const tables = ["ReviewEvent", "ReviewItem", "BulkJobTarget", "BulkJob", "WriteOperation", "WebhookEvent", "SyncQueue", "PreviewCode", "UsedNonce", "AuditLog", "CatalogIndex", "SkuIndex", "IndexState", "SafetyVerification", "WarningEntry", "PlacementDraft", "StaffRole", "AppSetting", "Session"];
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} CASCADE`);
}

beforeEach(async () => {
  resetDemoStore();
  await wipe();
});

describe("save flow (simulated writes)", () => {
  it("asks for live confirmation, then saves product + variant fields in order", async () => {
    const ctx = makeCtx();
    const req = { changes: [change(Z, "tagline", null, "Squish it"), change(ZV1, "price", "14.99", "15.5")], confirmLive: false };
    const first = await saveProduct(ctx, Z, req);
    expect(first.kind).toBe("confirm"); // publications unknown => potentially live
    const r = await saveProduct(ctx, Z, { ...req, confirmLive: true });
    expect(r.kind).toBe("result");
    if (r.kind !== "result") return;
    expect(r.status).toBe("saved");
    expect(r.simulated).toBe(true);
    const p = await ctx.gateway.getProduct(Z);
    expect(p!.metafields.tagline).toBe("Squish it");
    expect(p!.variants[0].price).toBe("15.50");
    const log = await prisma.auditLog.findFirst({ where: { action: "product.save" } });
    expect(log?.result).toBe("saved");
  });

  it("A10: a native edit after load is a conflict, resolved explicitly", async () => {
    const ctx = makeCtx();
    simulateNativeEdit(Z, (p) => (p.variants[0].price = "19.99"));
    const req = { changes: [change(ZV1, "price", "14.99", "16.00")], confirmLive: true };
    const r = await saveProduct(ctx, Z, req);
    expect(r.kind).toBe("conflicts");
    const keep = await saveProduct(ctx, Z, { ...req, resolutions: { [`${ZV1}|price`]: "keep_current" } });
    expect(keep.kind).toBe("nothing_to_save");
    expect((await ctx.gateway.getProduct(Z))!.variants[0].price).toBe("19.99");
    const over = await saveProduct(ctx, Z, { ...req, resolutions: { [`${ZV1}|price`]: "overwrite" } });
    expect(over.kind).toBe("result");
    expect((await ctx.gateway.getProduct(Z))!.variants[0].price).toBe("16.00");
  });

  it("A11: a partial failure keeps saved steps and retry only reruns the failed step", async () => {
    const ctx = makeCtx();
    injectFailure({ match: /VariantsBulkUpdate/, kind: "user_error" });
    const r = await saveProduct(ctx, Z, { changes: [change(Z, "tagline", null, "A"), change(ZV1, "price", "14.99", "15.00")], confirmLive: true });
    expect(r.kind).toBe("result");
    if (r.kind !== "result") return;
    expect(r.status).toBe("partial");
    const before = demoStore().log.filter((l) => /MetafieldsSet/.test(l)).length;
    const retry = await retryOperation(ctx, r.operationId);
    expect(retry.kind === "result" && retry.status).toBe("saved");
    expect(demoStore().log.filter((l) => /MetafieldsSet/.test(l)).length).toBe(before); // not resent
    expect((await ctx.gateway.getProduct(Z))!.variants[0].price).toBe("15.00");
  });

  it("A11: a lost response is verified by re-reading, not blindly resent", async () => {
    const ctx = makeCtx();
    injectFailure({ match: /MetafieldsSet/, kind: "lost_response" });
    const r = await saveProduct(ctx, Z, { changes: [change(Z, "tagline", null, "Once")], confirmLive: true });
    expect(r.kind === "result" && r.status).toBe("saved");
    expect(demoStore().log.filter((l) => /MetafieldsSet/.test(l)).length).toBe(1);
  });

  it("restore puts back before-values and skips values changed since", async () => {
    const ctx = makeCtx();
    const r = await saveProduct(ctx, Z, { changes: [change(Z, "tagline", null, "New"), change(ZV1, "price", "14.99", "15.00")], confirmLive: true });
    if (r.kind !== "result") throw new Error(r.kind);
    simulateNativeEdit(Z, (p) => (p.variants[0].price = "18.00"));
    const back = await restoreOperation(ctx, r.operationId, true);
    expect("skipped" in back && back.skipped.length).toBe(1);
    const p = await ctx.gateway.getProduct(Z);
    expect(p!.metafields.tagline ?? null).toBeNull();
    expect(p!.variants[0].price).toBe("18.00");
  });

  it("rejects read-only, forbidden and unprovisioned-capability edits server-side", async () => {
    const viewer = makeCtx(["viewer"]);
    await expect(saveProduct(viewer, Z, { changes: [change(Z, "tagline", null, "x")], confirmLive: true })).rejects.toMatchObject({ status: 403 });
    const merch = makeCtx(["merchandiser"]);
    await expect(saveProduct(merch, Z, { changes: [change(ZV1, "price", "14.99", "1.00")], confirmLive: true })).rejects.toMatchObject({ status: 403 });
    const r = await saveProduct(makeCtx(), Z, { changes: [change(Z, "tags", "[]", '["x"]')], confirmLive: true });
    expect(r.kind).toBe("invalid");
    const ro = { ...makeCtx(), readOnly: { on: true, reason: "maintenance" } };
    await expect(saveProduct(ro, Z, { changes: [change(Z, "tagline", null, "x")], confirmLive: true })).rejects.toMatchObject({ status: 423 });
  });

  it("safety warning accepts only approved library text", async () => {
    const ctx = makeCtx();
    const bad = await saveProduct(ctx, ORBIX, { changes: [change(ORBIX, "safety_warning", null, "Made up warning")], confirmLive: true });
    expect(bad.kind).toBe("invalid");
    await prisma.warningEntry.create({ data: { shop: DEMO_SHOP, code: "W1", text: "Approved text.", approved: true, approvedBy: "admin" } });
    const ok = await saveProduct(ctx, ORBIX, { changes: [change(ORBIX, "safety_warning", null, "Approved text.")], confirmLive: true });
    expect(ok.kind).toBe("result");
  });
});

describe("A02 draft idempotency", () => {
  it("double submission creates one draft", async () => {
    const ctx = makeCtx();
    const fam = "gid://shopify/Metaobject/719603171393";
    const [a, b] = await Promise.all([createDraft(ctx, "New Zorble", fam, "key-1"), createDraft(ctx, "New Zorble", fam, "key-1")]);
    expect(a.kind).toBe("created");
    expect(b.kind).toBe("created");
    if (a.kind !== "created" || b.kind !== "created") return;
    expect(a.productId).toBe(b.productId);
    const created = [...demoStore().products.values()].filter((p) => p.title === "New Zorble");
    expect(created).toHaveLength(1);
    expect(created[0].status).toBe("DRAFT");
  });
});

describe("review is bound to content", () => {
  it("submission is refused while blockers remain", async () => {
    await expect(submitForReview(makeCtx(), ORBIX, "dtc")).rejects.toThrow();
  });

  it("approval is rejected when content changed after submission, and returns to reassessment", async () => {
    const ctx = makeCtx();
    const p = await ctx.gateway.getProduct(POCKET_BIPPITS_ID);
    await prisma.reviewItem.create({ data: { shop: DEMO_SHOP, productId: POCKET_BIPPITS_ID, channel: "dtc", state: "in_review", digest: contentDigest(p!, "dtc"), submittedBy: "user-2" } });
    simulateNativeEdit(POCKET_BIPPITS_ID, (x) => (x.title = "Changed after submit"));
    await expect(decideReview(ctx, POCKET_BIPPITS_ID, "dtc", "approve", null)).rejects.toThrow(/changed after/);
    const item = await prisma.reviewItem.findFirst({ where: { productId: POCKET_BIPPITS_ID } });
    expect(item!.state).not.toBe("approved");
    expect(await prisma.reviewEvent.count({ where: { action: "approval_rejected_stale" } })).toBe(1);
  });

  it("a merchandiser cannot approve", async () => {
    await expect(decideReview(makeCtx(["merchandiser"]), Z, "dtc", "approve", null)).rejects.toMatchObject({ status: 403 });
  });
});

describe("A09 redaction", () => {
  it("users without wholesale access never receive restricted values", async () => {
    const ctx = makeCtx(["merchandiser"]);
    const p = await ctx.gateway.getProduct("gid://shopify/Product/fixture-4");
    const red = redactForUser(ctx, p!);
    expect(red.metafields.inner_pack).toBeUndefined();
    expect(red.metafields.case_quantity).toBeUndefined();
    expect(red.metafieldDigests).toBeUndefined();
  });
});

describe("A12 webhooks", () => {
  it("dedupes replays, ignores out-of-order, refetches from Shopify", async () => {
    const gw = demoGateway();
    await rebuildIndex(gw);
    const base = { shop: DEMO_SHOP, topic: "PRODUCTS_UPDATE", payload: { admin_graphql_api_id: Z, updated_at: "2027-01-01T00:00:00Z" } };
    expect(await intakeWebhook({ ...base, webhookId: "w1" })).toBe("queued");
    expect(await intakeWebhook({ ...base, webhookId: "w1" })).toBe("duplicate");
    expect(await intakeWebhook({ ...base, webhookId: "w2", payload: { ...base.payload, updated_at: "2020-01-01T00:00:00Z" } })).toBe("out_of_order");
    simulateNativeEdit(Z, (p) => (p.title = "Renamed natively"));
    expect(await drainSyncQueue(gw)).toBe(1);
    const row = await prisma.catalogIndex.findUnique({ where: { shop_productId: { shop: DEMO_SHOP, productId: Z } } });
    expect(row?.title).toBe("Renamed natively");
    expect(row?.stale).toBe(false);
  });
});

describe("A12 preview codes", () => {
  const secret = "test-secret";
  async function exchange(code: string, shop = DEMO_SHOP, opts: { nonce?: string; ts?: number } = {}) {
    const body = JSON.stringify({ code, shop });
    const ts = opts.ts ?? Date.now();
    const nonce = opts.nonce ?? randomUUID();
    return exchangePreviewCode({ body, path: "/preview/exchange", timestamp: ts, nonce, signature: signRequest(secret, "POST", "/preview/exchange", body, ts, nonce) });
  }

  it("single use, cross-shop rejected, bad signature rejected, expired rejected", async () => {
    const ctx = makeCtx();
    const { code } = await createPreviewCode(ctx, { productId: Z, variantId: null, channel: "dtc", draft: null });
    expect((await exchange(code, "other-shop.myshopify.com")).status).toBe(401);
    expect((await exchange(code)).status).toBe(200);
    expect((await exchange(code)).status).toBe(401); // reused
    const { code: c2 } = await createPreviewCode(ctx, { productId: Z, variantId: null, channel: "dtc", draft: null });
    const body = JSON.stringify({ code: c2, shop: DEMO_SHOP });
    expect((await exchangePreviewCode({ body, path: "/preview/exchange", timestamp: Date.now(), nonce: "n", signature: "00" })).status).toBe(401);
    expect((await exchange(c2, DEMO_SHOP, { ts: Date.now() - 10 * 60_000 })).status).toBe(401);
    await prisma.previewCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await exchange(c2)).status).toBe(401);
  });

  it("DTC payload never carries wholesale fields", async () => {
    const { payload } = await createPreviewCode(makeCtx(), { productId: "gid://shopify/Product/fixture-4", variantId: null, channel: "dtc", draft: null });
    const s = JSON.stringify(payload);
    expect(s).not.toMatch(/inner_pack|case_quantity|display_type/);
  });
});

describe("A14 catalog counts and select all", () => {
  it("counts cover the whole index, not just the page", async () => {
    await rebuildIndex(demoGateway());
    const page = await queryCatalog(DEMO_SHOP, { view: "all" }, null);
    expect(page.rows.length).toBe(50);
    expect(page.total).toBe(126);
    const counts = await countViews(DEMO_SHOP, { view: "all" });
    expect(counts.all).toBe(126);
    const ids = await allMatchingIds(DEMO_SHOP, { view: "all" });
    expect(ids).toHaveLength(126);
    const second = await queryCatalog(DEMO_SHOP, { view: "all" }, page.nextCursor);
    expect(second.rows.some((r) => page.rows.some((p) => p.productId === r.productId))).toBe(false);
  });
});

describe("bulk jobs (simulated)", () => {
  it("dry run, confirm, process; conflicts are not overwritten; retry only failed", async () => {
    const ctx = makeCtx();
    await prisma.staffRole.create({ data: { shop: DEMO_SHOP, userId: ctx.userId, roles: ALL, grantedBy: "test" } });
    const ids = [Z, ORBIX, "gid://shopify/Product/fixture-3"];
    const job = await createDryRun(ctx, "badge", { badge: "New" }, { productIds: ids });
    expect(job.status).toBe("dry_run");
    simulateNativeEdit(ORBIX, (p) => (p.metafields.badge = "Limited"));
    injectFailure({ match: /MetafieldsSet/, kind: "user_error" });
    await confirmJob(ctx, job.id);
    await processJob(job.id, ctx.gateway);
    const after = await prisma.bulkJob.findUnique({ where: { id: job.id }, include: { targets: true } });
    const byId = Object.fromEntries(after!.targets.map((t) => [t.productId, t.status]));
    expect(byId[ORBIX]).toBe("conflicted");
    expect(Object.values(byId).filter((s) => s === "failed")).toHaveLength(1);
    expect(after!.status).toBe("partial");
    expect((await ctx.gateway.getProduct(ORBIX))!.metafields.badge).toBe("Limited");
    expect(await retryJob(ctx, job.id)).toBe(1);
    await processJob(job.id, ctx.gateway);
    const done = await prisma.bulkJob.findUnique({ where: { id: job.id } });
    expect(done!.saved).toBe(2);
    expect(done!.conflicted).toBe(1);
  });

  it("pauses when the initiating user loses the capability", async () => {
    const ctx = makeCtx();
    await prisma.staffRole.create({ data: { shop: DEMO_SHOP, userId: ctx.userId, roles: ["merchandiser"], grantedBy: "test" } });
    const job = await createDryRun(ctx, "badge", { badge: "New" }, { productIds: [Z] });
    await confirmJob(ctx, job.id);
    await processJob(job.id, ctx.gateway);
    expect((await prisma.bulkJob.findUnique({ where: { id: job.id } }))!.status).toBe("paused_reauth");
  });
});

describe("A18 uninstall", () => {
  it("stops jobs and invalidates sessions and preview codes, never touches products", async () => {
    const ctx = makeCtx();
    const job = await createDryRun(ctx, "badge", { badge: "New" }, { productIds: [Z] });
    await createPreviewCode(ctx, { productId: Z, variantId: null, channel: "dtc", draft: null });
    const before = demoStore().log.length;
    expect(await intakeWebhook({ shop: DEMO_SHOP, topic: "APP_UNINSTALLED", webhookId: "u1", payload: {} })).toBe("uninstalled");
    expect((await prisma.bulkJob.findUnique({ where: { id: job.id } }))!.status).toBe("cancelled");
    expect(await prisma.previewCode.count()).toBe(0);
    expect(demoStore().log.slice(before).some((l) => /Update|Set|Delete/.test(l))).toBe(false);
    await handleUninstall(DEMO_SHOP); // idempotent
  });
});
