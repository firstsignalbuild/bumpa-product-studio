// Core domain types for Bumpa Product Studio.
// Everything here is framework-free so it can be unit tested and shared by
// the app server, the worker and the demo gateway.

export type Gid = string;
export type Channel = "dtc" | "wholesale";
export const CHANNELS: Channel[] = ["dtc", "wholesale"];

export type TemplateId = "zorbles" | "orbix" | "bippits" | "general";

export type ShopifyStatus = "ACTIVE" | "DRAFT" | "ARCHIVED" | "UNLISTED";

export type ReviewState =
  | "incomplete"
  | "ready_for_review"
  | "in_review"
  | "approved"
  | "changes_requested";

export interface MetaRef {
  id: Gid;
  handle: string;
  name: string;
}

export interface FamilyRecord extends MetaRef {
  brandId: Gid | null;
  divisionId: Gid | null;
  /** Family-level defaults (field-map section 8). Keyed by logical field id. */
  defaults: Record<string, string | null>;
  template: TemplateId | null;
}

export interface BrandRecord extends MetaRef {
  brandType: string | null;
  parentBrandId: Gid | null;
}

export interface MediaItem {
  id: Gid;
  alt: string | null;
  url: string | null;
  status: "READY" | "PROCESSING" | "FAILED" | "UPLOADED";
  mediaContentType: "IMAGE" | "VIDEO" | "EXTERNAL_VIDEO" | "MODEL_3D";
}

export interface VariantRecord {
  id: Gid;
  position: number;
  title: string;
  /** Native option values, e.g. { Character: "Axolotl" }. Never duplicated in a metafield. */
  options: Record<string, string>;
  sku: string | null;
  /** All barcodes in Shopify order. The first is the primary barcode shown in the grid. */
  barcodes: string[];
  /** Decimal string exactly as Shopify returns it. Never parsed to float for storage. */
  price: string;
  compareAtPrice: string | null;
  availableForSale: boolean;
  inventoryQuantity: number | null;
  mediaId: Gid | null;
  imageUrl: string | null;
  /** Variant metafields in the custom namespace, keyed by key. */
  metafields: Record<string, string | null>;
  /** compareDigest per metafield key, for compare-and-set writes. Missing key = no value yet. */
  metafieldDigests?: Record<string, string>;
}

export interface Publication {
  id: Gid;
  name: string;
  isPublished: boolean;
}

export interface ProductRecord {
  id: Gid;
  title: string;
  handle: string;
  status: ShopifyStatus;
  vendor: string;
  productType: string;
  descriptionHtml: string;
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  category: string | null;
  updatedAt: string;
  /** null = unknown. Unknown publication is treated as potentially live. */
  publications: Publication[] | null;
  options: { id: Gid; name: string; position: number }[];
  /** Collection membership. `automated` collections are read-only in Studio. */
  collections?: { id: Gid; title: string; automated: boolean }[];
  media: MediaItem[];
  /** Product metafields in the custom namespace, keyed by key. */
  metafields: Record<string, string | null>;
  metafieldDigests?: Record<string, string>;
  variants: VariantRecord[];
}

export interface CatalogContext {
  families: Record<Gid, FamilyRecord>;
  brands: Record<Gid, BrandRecord>;
  divisions: Record<Gid, MetaRef>;
  /** Normalized SKU -> owners across the shop (from the catalog index). */
  skuIndex: Map<string, { productId: Gid; productTitle: string; variantId: Gid; variantTitle: string }[]>;
  /** Whether the shop-wide SKU index is complete enough to trust. */
  skuIndexComplete: boolean;
}

export interface StudioUser {
  shop: string;
  userId: string;
  name: string;
  email?: string | null;
}
