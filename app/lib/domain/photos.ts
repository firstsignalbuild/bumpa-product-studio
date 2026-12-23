// Variant photos (FR-03). Shopify attaches one image to a variant, so a
// variant's photos are its native image (the main photo) followed by the
// ordered extras in custom.gallery. Everything that shows or edits variant
// photos goes through this file so the order and de-duplication rules match.

import type { Gid, MediaItem, ProductRecord, VariantRecord } from "./types";

/** Shopify's limit on values in a list metafield. */
export const MAX_GALLERY_PHOTOS = 128;

/** Parse a stored list.file_reference value. Unreadable values count as empty. */
export function parseGallery(value: string | null | undefined): Gid[] {
  if (!value) return [];
  try {
    const ids = JSON.parse(value);
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Canonical form for comparing and writing. An empty gallery is "", which clears the field. */
export function serializeGallery(ids: Gid[]): string {
  return ids.length ? JSON.stringify(ids) : "";
}

/** All photos for a variant, main photo first, without repeats. */
export function variantPhotoIds(mainId: Gid | null | undefined, gallery: string | null | undefined): Gid[] {
  return [...new Set([...(mainId ? [mainId] : []), ...parseGallery(gallery)])];
}

/** Split an ordered photo list into the two fields that store it. */
export function photoFields(photos: Gid[]): { variant_image: string; gallery: string } {
  const [main = "", ...rest] = [...new Set(photos)];
  return { variant_image: main, gallery: serializeGallery(rest) };
}

/** Photos the storefront can show: resolved against product media and fully processed. */
export function variantPhotos(product: Pick<ProductRecord, "media">, v: Pick<VariantRecord, "mediaId" | "metafields">): MediaItem[] {
  const byId = new Map(product.media.map((m) => [m.id, m]));
  return variantPhotoIds(v.mediaId, v.metafields.gallery)
    .map((id) => byId.get(id))
    .filter((m): m is MediaItem => !!m && m.status === "READY");
}

/** Check a proposed main photo. Returns an error message or null. */
export function validateMainPhoto(media: MediaItem[], id: Gid | null): string | null {
  if (!id) return "A variant that has a photo must keep at least one";
  const m = media.find((x) => x.id === id);
  if (!m) return "The main photo must be one of this product's images";
  if (m.mediaContentType !== "IMAGE") return "The main photo must be an image";
  if (m.status === "FAILED") return "Shopify could not process the main photo. Choose another one.";
  if (m.status !== "READY") return "Shopify is still processing the main photo. Wait a moment and save again.";
  return null;
}

/** Check proposed extra photos. Files already in the gallery may stay even if they left the product. */
export function validateGallery(media: MediaItem[], value: string, current: string | null | undefined): string | null {
  const ids = parseGallery(value);
  if (ids.length > MAX_GALLERY_PHOTOS) return `A variant can have at most ${MAX_GALLERY_PHOTOS} extra photos`;
  const byId = new Map(media.map((m) => [m.id, m]));
  const kept = new Set(parseGallery(current));
  for (const id of ids) {
    if (kept.has(id)) continue;
    const m = byId.get(id);
    if (!m) return "Extra photos must be images on this product";
    if (m.mediaContentType !== "IMAGE") return "Extra photos must be images";
    if (m.status === "FAILED") return "Shopify could not process one of the extra photos. Remove it or upload it again.";
  }
  return null;
}
