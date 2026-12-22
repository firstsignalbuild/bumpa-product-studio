// A07 (simulated): failed upload earns no credit, retry creates exactly one
// file, detaching a shared photo leaves it available on the other product.

import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import prisma from "../../app/db.server";
import { capabilitiesFor, type Role } from "../../app/lib/domain/roles";
import type { StudioContext } from "../../app/lib/server/context.server";
import { demoGateway, demoStore, DEMO_SHOP, injectFailure, resetDemoStore } from "../../app/lib/server/demoGateway.server";
import { attachUpload, detachMedia, stageUpload, validateUpload } from "../../app/lib/server/media.server";
import { dtcPayload } from "../../app/lib/server/preview.server";
import { saveProduct } from "../../app/lib/server/products.server";
import { photoFields } from "../../app/lib/domain/photos";
import { collectChanges } from "../../app/lib/domain/writePlan";
import { FILE_REFERENCES } from "../../app/lib/shopify/operations";

const ROLES: Role[] = ["merchandiser", "catalog_manager"];
const ctx = (): StudioContext => ({ mode: "demo", shop: DEMO_SHOP, userId: "u1", userName: "u1", roles: ROLES, caps: capabilitiesFor(ROLES), gateway: demoGateway(), correlationId: randomUUID(), readOnly: { on: false, reason: null } });
const ORBIX = "gid://shopify/Product/fixture-2";
const FILAMENT = "gid://shopify/Product/fixture-3";

beforeEach(async () => {
  resetDemoStore();
  await prisma.$executeRawUnsafe(`TRUNCATE "WriteOperation", "AuditLog", "PlacementDraft", "CatalogIndex", "SkuIndex", "ReviewItem", "ReviewEvent" CASCADE`);
});

describe("variant photos (simulated)", () => {
  it("uploads, saves several photos on one variant, previews them in order and guards detach", async () => {
    const c = ctx();
    const ids: string[] = [];
    for (const n of ["a", "b", "c"]) ids.push((await attachUpload(c, ORBIX, { resourceUrl: `https://demo.invalid/staged/${n}.png`, filename: `${n}.png`, alt: n, key: n })).fileId!);
    const before = (await c.gateway.getProduct(ORBIX))!;
    const v = before.variants[0];
    const res = await saveProduct(c, ORBIX, { changes: collectChanges(before, {}, { [v.id]: photoFields(ids) }), confirmLive: true });
    expect(res).toMatchObject({ kind: "result", status: "saved" });

    const after = (await c.gateway.getProduct(ORBIX))!;
    const shown = dtcPayload(after, undefined).variants;
    expect(shown.find((x) => x.id === v.id)!.photos.map((m) => m.id)).toEqual(ids);
    expect(after.variants.slice(1)).toEqual(before.variants.slice(1));

    const blocked = await detachMedia(c, ORBIX, ids[1]);
    expect(blocked).toMatchObject({ ok: false, error: expect.stringContaining(v.title) });
    expect((await c.gateway.getProduct(ORBIX))!.media).toHaveLength(3);

    // Removing it from the variant frees it.
    const drop = await saveProduct(c, ORBIX, { changes: collectChanges(after, {}, { [v.id]: photoFields([ids[0], ids[2]]) }), confirmLive: true });
    expect(drop).toMatchObject({ status: "saved" });
    expect(await detachMedia(c, ORBIX, ids[1])).toEqual({ ok: true });
  });

  it("rejects removing the last photo and photos from another product", async () => {
    const c = ctx();
    const p = (await c.gateway.getProduct(ORBIX))!;
    const change = (fieldId: string, after: string | null) => ({ changes: [{ ownerId: p.variants[0].id, ownerLabel: "v", fieldId, before: null, after }], confirmLive: true });
    expect(await saveProduct(c, ORBIX, change("variant_image", null))).toMatchObject({ kind: "invalid" });
    expect(await saveProduct(c, ORBIX, change("gallery", '["gid://shopify/MediaImage/elsewhere"]'))).toMatchObject({ kind: "invalid" });
  });
});

describe("A07 media", () => {
  it("validates type and size before staging", async () => {
    expect(validateUpload({ filename: "a.pdf", mimeType: "application/pdf", fileSize: 10 })).toMatch(/JPG/);
    expect(validateUpload({ filename: "a.png", mimeType: "image/png", fileSize: 30 * 1024 * 1024 })).toMatch(/20 MB/);
    const r = await stageUpload(ctx(), ORBIX, { filename: "hero.png", mimeType: "image/png", fileSize: 1000 });
    expect(r.ok).toBe(true);
  });

  it("a file Shopify fails to process is never attached; a re-upload succeeds once", async () => {
    const c = ctx();
    const failed = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/broken.png", filename: "hero.png", alt: "Orbix spinner", key: "k1" });
    expect(failed.ok).toBe(false);
    expect((await c.gateway.getProduct(ORBIX))!.media).toHaveLength(0);
    const ok = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/hero.png", filename: "hero.png", alt: "Orbix spinner", key: "k1" });
    expect(ok.ok).toBe(true);
    const again = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/hero.png", filename: "hero.png", alt: "Orbix spinner", key: "k1" });
    expect(again.duplicateSubmission).toBe(true);
    expect((await c.gateway.getProduct(ORBIX))!.media).toHaveLength(1);
  });

  it("a lost fileCreate response is found again on retry instead of creating a duplicate", async () => {
    const c = ctx();
    injectFailure({ match: /StudioFileCreate/, kind: "lost_response" });
    const first = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/a.png", filename: "a.png", alt: "A", key: "k2" });
    expect(first.status).toBe("uncertain");
    const before = demoStore().files.size;
    const retry = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/a.png", filename: "a.png", alt: "A", key: "k2" });
    expect(retry.ok).toBe(true);
    expect(demoStore().files.size).toBe(before);
    expect((await c.gateway.getProduct(ORBIX))!.media).toHaveLength(1);
  });

  it("detaching a shared photo keeps it on the other product and in Files", async () => {
    const c = ctx();
    const up = await attachUpload(c, ORBIX, { resourceUrl: "https://demo.invalid/staged/shared.png", filename: "shared.png", alt: "Shared", key: "k3" });
    await c.gateway.client.request(FILE_REFERENCES, { files: [{ id: up.fileId, referencesToAdd: [FILAMENT] }] });
    const r = await detachMedia(c, ORBIX, up.fileId!);
    expect(r.ok).toBe(true);
    expect((await c.gateway.getProduct(ORBIX))!.media).toHaveLength(0);
    expect((await c.gateway.getProduct(FILAMENT))!.media.map((m) => m.id)).toContain(up.fileId);
    expect(demoStore().files.has(up.fileId!)).toBe(true);
    expect(demoStore().log).not.toContain("StudioFileDelete");
  });

  it("viewers cannot upload or detach", async () => {
    const v = { ...ctx(), roles: ["viewer"] as Role[], caps: capabilitiesFor(["viewer"]) };
    await expect(stageUpload(v, ORBIX, { filename: "a.png", mimeType: "image/png", fileSize: 10 })).rejects.toMatchObject({ status: 403 });
    await expect(detachMedia(v, ORBIX, "gid://shopify/MediaImage/x")).rejects.toMatchObject({ status: 403 });
  });
});
