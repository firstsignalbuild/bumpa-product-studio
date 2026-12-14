// Maps Admin GraphQL responses (2026-10) into domain records.

import type { BrandRecord, FamilyRecord, MediaItem, MetaRef, ProductRecord, TemplateId, VariantRecord } from "../domain/types";

type Node<T> = { nodes: T[] };
interface MfNode {
  key: string;
  value: string | null;
  compareDigest?: string;
}

/** `metafields(keys:)` returns namespaced keys ("custom.tagline"); strip the namespace. */
export function mapMetafields(nodes: MfNode[] | undefined): { values: Record<string, string | null>; digests: Record<string, string> } {
  const values: Record<string, string | null> = {};
  const digests: Record<string, string> = {};
  for (const n of nodes ?? []) {
    const key = n.key.startsWith("custom.") ? n.key.slice(7) : n.key;
    if (key === "variant_group") continue; // retired duplicate; never read
    values[key] = n.value;
    if (n.compareDigest) digests[key] = n.compareDigest;
  }
  return { values, digests };
}

export function catalogTitle(raw: string | null | undefined, id: string): string {
  if (!raw) return id;
  return raw.replace(/^Channel Catalog \d+ for /, "");
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function mapVariant(v: any): VariantRecord {
  const mf = mapMetafields(v.metafields?.nodes);
  const media = v.media?.nodes?.[0];
  return {
    id: v.id,
    position: v.position,
    title: v.title,
    options: Object.fromEntries((v.selectedOptions ?? []).map((o: any) => [o.name, o.value])),
    sku: v.sku ?? null,
    barcodes: (v.barcodes?.nodes ?? []).map((b: any) => String(b.value)),
    price: String(v.price),
    compareAtPrice: v.compareAtPrice ?? null,
    availableForSale: !!v.availableForSale,
    inventoryQuantity: v.inventoryQuantity ?? null,
    mediaId: media?.id ?? null,
    imageUrl: media?.image?.url ?? null,
    metafields: mf.values,
    metafieldDigests: mf.digests,
  };
}

export function mapProduct(p: any, variants: VariantRecord[]): ProductRecord {
  const mf = mapMetafields(p.metafields?.nodes);
  const pubs = p.resourcePublicationsV2?.nodes;
  return {
    id: p.id,
    title: p.title,
    handle: p.handle,
    status: p.status,
    vendor: p.vendor ?? "",
    productType: p.productType ?? "",
    descriptionHtml: p.descriptionHtml ?? "",
    tags: p.tags ?? [],
    seoTitle: p.seo?.title ?? null,
    seoDescription: p.seo?.description ?? null,
    category: p.category?.fullName ?? null,
    updatedAt: p.updatedAt,
    publications: Array.isArray(pubs)
      ? pubs.map((n: any) => ({ id: n.publication.id, name: catalogTitle(n.publication.catalog?.title, n.publication.id), isPublished: n.isPublished }))
      : null,
    options: p.options ?? [],
    collections: (p.collections?.nodes ?? []).map((c: any) => ({ id: c.id, title: c.title, automated: !!c.ruleSet })),
    media: (p.media?.nodes ?? []).map(
      (m: any): MediaItem => ({ id: m.id, alt: m.alt ?? null, url: m.preview?.image?.url ?? null, status: m.status, mediaContentType: m.mediaContentType }),
    ),
    metafields: mf.values,
    metafieldDigests: mf.digests,
    variants,
  };
}

function fieldsOf(n: { fields: { key: string; value: string | null }[] }): Record<string, string | null> {
  return Object.fromEntries(n.fields.map((f) => [f.key, f.value]));
}

const TEMPLATE_IDS: TemplateId[] = ["zorbles", "orbix", "bippits", "general"];

export function mapReferenceData(data: any): {
  families: Record<string, FamilyRecord>;
  brands: Record<string, BrandRecord>;
  divisions: Record<string, MetaRef>;
} {
  const families: Record<string, FamilyRecord> = {};
  for (const n of (data.families as Node<any>).nodes) {
    const f = fieldsOf(n);
    const tpl = (f.template ?? "").toLowerCase() as TemplateId;
    const { name, slug, brand, division, description, template, ...rest } = f;
    void slug;
    void description;
    void template;
    families[n.id] = {
      id: n.id,
      handle: n.handle,
      name: name ?? n.handle,
      brandId: brand ?? null,
      divisionId: division ?? null,
      template: TEMPLATE_IDS.includes(tpl) ? tpl : null,
      defaults: rest,
    };
  }
  const brands: Record<string, BrandRecord> = {};
  for (const n of (data.brands as Node<any>).nodes) {
    const f = fieldsOf(n);
    brands[n.id] = { id: n.id, handle: n.handle, name: f.name ?? n.handle, brandType: f.brand_type ?? null, parentBrandId: f.parent_brand ?? null };
  }
  const divisions: Record<string, MetaRef> = {};
  for (const n of (data.divisions as Node<any>).nodes) {
    const f = fieldsOf(n);
    divisions[n.id] = { id: n.id, handle: n.handle, name: f.name ?? n.handle };
  }
  return { families, brands, divisions };
}
