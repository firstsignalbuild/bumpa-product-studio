// Gateway between Studio and Shopify. The live implementation calls the Admin
// GraphQL API with the current user's online session; the demo implementation
// serves typed fixtures and simulates writes in memory. Both run the exact
// same write plans through the same executor.

import type { AdminClient } from "../domain/executor";
import type { BrandRecord, FamilyRecord, Gid, MetaRef, ProductRecord } from "../domain/types";

export interface ReferenceData {
  families: Record<Gid, FamilyRecord>;
  brands: Record<Gid, BrandRecord>;
  divisions: Record<Gid, MetaRef>;
}

export interface ProductPage {
  ids: Gid[];
  endCursor: string | null;
  hasNextPage: boolean;
}

export interface DefinitionInfo {
  owner: "product" | "variant";
  key: string;
  type: string;
  storefrontAccess: string;
  count: number;
  choices?: string[];
}

export interface StudioGateway {
  mode: "live" | "demo";
  shop: string;
  client: AdminClient;
  getProduct(id: Gid): Promise<ProductRecord | null>;
  listProductIds(after: string | null, first: number): Promise<ProductPage>;
  referenceData(): Promise<ReferenceData>;
  definitions(): Promise<{ metafields: DefinitionInfo[]; metaobjectTypes: string[] }>;
  findDuplicateCandidates(title: string): Promise<{ id: Gid; title: string; handle: string; status: string }[]>;
  createDraft(title: string, familyId: Gid, idempotencyKey: string): Promise<{ id: Gid } | { error: string }>;
}
