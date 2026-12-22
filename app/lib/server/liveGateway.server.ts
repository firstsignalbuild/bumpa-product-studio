import type { AdminClient, GraphQLResult } from "../domain/executor";
import { TransportError } from "../domain/executor";
import type { Gid, ProductRecord } from "../domain/types";
import {
  CATALOG_PAGE_QUERY,
  DEFINITIONS_QUERY,
  DUPLICATE_CANDIDATES_QUERY,
  PRODUCT_CREATE_DRAFT,
  PRODUCT_MEDIA_QUERY,
  PRODUCT_QUERY,
  REFERENCE_DATA_QUERY,
} from "../shopify/operations";
import { mapProduct, mapReferenceData, mapVariant } from "../shopify/mappers";
import type { DefinitionInfo, ReferenceData, StudioGateway } from "./gateway";

/** Minimal shape of the `admin` object returned by authenticate.admin(). */
export interface ShopifyAdminApi {
  graphql(query: string, options?: { variables?: Record<string, unknown> }): Promise<Response>;
}

export function adminClient(admin: ShopifyAdminApi): AdminClient {
  return {
    async request(query, variables) {
      let res: Response;
      try {
        res = await admin.graphql(query, { variables });
      } catch (e) {
        // The library throws on GraphQL errors and on HTTP failures. Normalize both.
        const err = e as { response?: Response; body?: { errors?: unknown }; message?: string };
        if (err.body?.errors) {
          const errors = err.body.errors as { graphQLErrors?: GraphQLResult["errors"] } | GraphQLResult["errors"];
          const list = Array.isArray(errors) ? errors : (errors?.graphQLErrors ?? [{ message: String(err.message) }]);
          return { errors: list };
        }
        throw new TransportError(err.message ?? "Network error", err.response?.status ?? null);
      }
      if (!res.ok) throw new TransportError(`HTTP ${res.status}`, res.status);
      return (await res.json()) as GraphQLResult;
    },
  };
}

async function must<T = Record<string, unknown>>(client: AdminClient, query: string, variables?: Record<string, unknown>): Promise<T> {
  const r = await client.request(query, variables);
  if (r.errors?.length) throw new Error(r.errors.map((e) => e.message).join("; "));
  return r.data as T;
}

let refCache: { shop: string; at: number; data: ReferenceData } | null = null;

export function liveGateway(shop: string, admin: ShopifyAdminApi): StudioGateway {
  const client = adminClient(admin);
  return {
    mode: "live",
    shop,
    client,
    async getProduct(id: Gid): Promise<ProductRecord | null> {
      // Load full paginated data: every variant, no hardcoded maximum.
      let after: string | null = null;
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      let productNode: any = null;
      const variants = [];
      do {
        /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
        const data: any = await must(client, PRODUCT_QUERY, { id, variantsAfter: after });
        if (!data.product) return null;
        productNode ??= data.product;
        variants.push(...data.product.variants.nodes.map(mapVariant));
        after = data.product.variants.pageInfo.hasNextPage ? data.product.variants.pageInfo.endCursor : null;
      } while (after);
      // Products with many characters have more than one page of media.
      const media = productNode.media;
      for (let page = media.pageInfo; page.hasNextPage; ) {
        /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
        const data: any = await must(client, PRODUCT_MEDIA_QUERY, { id, after: page.endCursor });
        if (!data.product) return null;
        media.nodes.push(...data.product.media.nodes);
        page = data.product.media.pageInfo;
      }
      return mapProduct(productNode, variants);
    },
    async listProductIds(after, first) {
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const data: any = await must(client, CATALOG_PAGE_QUERY, { first, after });
      return {
        ids: data.products.nodes.map((n: { id: string }) => n.id),
        endCursor: data.products.pageInfo.endCursor,
        hasNextPage: data.products.pageInfo.hasNextPage,
      };
    },
    async referenceData() {
      if (refCache && refCache.shop === shop && Date.now() - refCache.at < 60_000) return refCache.data;
      const data = mapReferenceData(await must(client, REFERENCE_DATA_QUERY));
      refCache = { shop, at: Date.now(), data };
      return data;
    },
    async definitions() {
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const data: any = await must(client, DEFINITIONS_QUERY);
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const map = (owner: "product" | "variant", nodes: any[]): DefinitionInfo[] =>
        nodes.map((n) => ({
          owner,
          key: n.key,
          type: n.type.name,
          storefrontAccess: n.access.storefront,
          count: n.metafieldsCount,
          choices: (() => {
            const c = n.validations.find((v: { name: string }) => v.name === "choices");
            return c ? JSON.parse(c.value) : undefined;
          })(),
        }));
      return {
        metafields: [...map("product", data.product.nodes), ...map("variant", data.variant.nodes)],
        metaobjectTypes: data.metaobjectDefinitions.nodes.map((n: { type: string }) => n.type),
      };
    },
    async findDuplicateCandidates(title) {
      const q = `title:${JSON.stringify(title.trim())}`;
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const data: any = await must(client, DUPLICATE_CANDIDATES_QUERY, { query: q });
      return data.products.nodes;
    },
    async createDraft(title, familyId) {
      const r = await client.request(PRODUCT_CREATE_DRAFT, {
        product: {
          title: title.trim(),
          status: "DRAFT",
          metafields: [{ namespace: "custom", key: "product_family", type: "metaobject_reference", value: familyId }],
        },
      });
      if (r.errors?.length) return { error: r.errors.map((e) => e.message).join("; ") };
      /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
      const p: any = r.data?.productCreate;
      if (p?.userErrors?.length) return { error: p.userErrors.map((u: { message: string }) => u.message).join("; ") };
      return { id: p.product.id };
    },
  };
}
