import { describe, expect, it } from "vitest";
import { MAX_GALLERY_PHOTOS, parseGallery, photoFields, validateGallery, validateMainPhoto, variantPhotoIds, variantPhotos } from "../../app/lib/domain/photos";
import { collectChanges, detectConflicts, planRestore, planWrites } from "../../app/lib/domain/writePlan";
import { preflightPaste } from "../../app/lib/domain/variants";
import { liveGateway } from "../../app/lib/server/liveGateway.server";
import { pocket } from "../helpers";

const HERO = "gid://shopify/MediaImage/fixture-pb-hero";
const ALT = "gid://shopify/MediaImage/fixture-pb-alt";

describe("variant photo order", () => {
  it("puts the main photo first and drops repeats", () => {
    expect(variantPhotoIds("a", JSON.stringify(["b", "a", "c", "b"]))).toEqual(["a", "b", "c"]);
    expect(variantPhotoIds(null, null)).toEqual([]);
    expect(parseGallery("not json")).toEqual([]);
  });

  it("splits a list into the main photo and the gallery, and round trips", () => {
    const f = photoFields(["a", "b", "c"]);
    expect(f).toEqual({ variant_image: "a", gallery: '["b","c"]' });
    expect(variantPhotoIds(f.variant_image, f.gallery)).toEqual(["a", "b", "c"]);
    expect(photoFields(["a"]).gallery).toBe("");
  });

  it("shows only processed photos that are on the product", () => {
    const p = pocket();
    p.media[0].status = "PROCESSING";
    const v = { ...p.variants[0], metafields: { gallery: JSON.stringify([HERO, ALT, "gid://shopify/MediaImage/gone"]) } };
    expect(variantPhotos(p, v).map((m) => m.id)).toEqual([p.variants[0].mediaId, ALT]);
  });
});

describe("photo validation", () => {
  const media = pocket().media;
  it("rejects missing, unprocessed and foreign photos", () => {
    expect(validateMainPhoto(media, null)).toMatch(/at least one/);
    expect(validateMainPhoto(media, "gid://shopify/MediaImage/other")).toMatch(/this product/);
    expect(validateMainPhoto([{ ...media[0], status: "PROCESSING" }], HERO)).toMatch(/still processing/);
    expect(validateMainPhoto(media, HERO)).toBeNull();
    expect(validateGallery(media, JSON.stringify(["gid://shopify/MediaImage/other"]), null)).toMatch(/on this product/);
    expect(validateGallery(media, JSON.stringify(["gid://shopify/MediaImage/other"]), '["gid://shopify/MediaImage/other"]')).toBeNull();
    expect(validateGallery(media, JSON.stringify(Array.from({ length: MAX_GALLERY_PHOTOS + 1 }, (_, i) => `x${i}`)), null)).toMatch(/at most/);
  });
});

describe("photo writes", () => {
  it("writes the main photo natively and the extras to custom.gallery, for that variant only", () => {
    const p = pocket();
    const v = p.variants[0];
    const changes = collectChanges(p, {}, { [v.id]: photoFields([HERO, v.mediaId!, ALT]) });
    expect(changes.map((c) => [c.ownerId, c.fieldId])).toEqual([[v.id, "variant_image"], [v.id, "gallery"]]);
    const steps = planWrites(p, changes);
    expect(steps.map((s) => s.kind)).toEqual(["metafieldsSet", "variantsBulkUpdate"]);
    expect(steps[0].variables.metafields).toEqual([{ ownerId: v.id, namespace: "custom", key: "gallery", type: "list.file_reference", value: JSON.stringify([v.mediaId, ALT]), compareDigest: null }]);
    expect(steps[1].variables.variants).toEqual([{ id: v.id, mediaId: HERO }]);
  });

  it("does nothing when the photos are unchanged, and clears the field when extras go", () => {
    const p = pocket();
    const v = p.variants[0];
    // Shopify may escape slashes in stored JSON; that is not a change.
    v.metafields.gallery = JSON.stringify([HERO]).replace(/\//g, "\\/");
    expect(collectChanges(p, {}, { [v.id]: photoFields([v.mediaId!, HERO]) })).toEqual([]);
    const changes = collectChanges(p, {}, { [v.id]: photoFields([v.mediaId!]) });
    expect(planWrites(p, changes).map((s) => s.kind)).toEqual(["metafieldsDelete"]);
  });

  it("reports a conflict when someone else changed the gallery", () => {
    const p = pocket();
    const v = p.variants[0];
    const changes = collectChanges(p, {}, { [v.id]: photoFields([v.mediaId!, HERO]) });
    const now = structuredClone(p);
    now.variants[0].metafields.gallery = JSON.stringify([ALT]);
    expect(detectConflicts(changes, now).map((c) => c.fieldId)).toEqual(["gallery"]);
  });

  it("restore puts a replaced main photo back but never leaves a variant without one", () => {
    const p = pocket();
    const v = p.variants[0];
    const change = (before: string | null) => [{ ownerId: v.id, ownerLabel: v.title, fieldId: "variant_image", before, after: v.mediaId }];
    expect(planRestore(p, change(HERO)).steps[0].variables.variants).toEqual([{ id: v.id, mediaId: HERO }]);
    expect(planRestore(p, change(null))).toMatchObject({ steps: [], skipped: [{ fieldId: "variant_image" }] });
  });

  it("pasting past the last grid column never touches photos", () => {
    const p = pocket();
    const { next } = preflightPaste(p.variants, {}, [p.variants[0].id], "display_rank", "10\tx\ty");
    expect(next[p.variants[0].id]).toEqual({ display_rank: "10" });
  });
});

describe("live gateway", () => {
  it("loads every page of product media", async () => {
    const page = (id: string, hasNextPage: boolean) => ({ pageInfo: { hasNextPage, endCursor: id }, nodes: [{ id, status: "READY", mediaContentType: "IMAGE" }] });
    const asked: unknown[] = [];
    const admin = {
      async graphql(query: string, o?: { variables?: Record<string, unknown> }) {
        const more = query.includes("StudioProductMedia");
        if (more) asked.push(o?.variables?.after);
        const product = more ? { media: asked.length === 1 ? page("m2", true) : page("m3", false) } : { id: "p", title: "P", media: page("m1", true), variants: { nodes: [], pageInfo: { hasNextPage: false } } };
        return new Response(JSON.stringify({ data: { product } }));
      },
    };
    const p = await liveGateway("test.myshopify.com", admin).getProduct("p");
    expect(p!.media.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(asked).toEqual(["m1", "m2"]);
  });
});
