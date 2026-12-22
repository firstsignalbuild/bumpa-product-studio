// Demo mode: typed fixtures plus simulated writes held in memory.
// Nothing here talks to Shopify. Every screen shows a "Demo mode" banner and
// every saved result is labeled "Simulated".

import { createHash } from "node:crypto";
import { BRANDS, DIVISIONS, FAMILIES, FIXTURE_SHOP, buildFixtureProducts } from "../../../fixtures/devstore";
import type { AdminClient, GraphQLResult } from "../domain/executor";
import { TransportError } from "../domain/executor";
import { FIELDS } from "../domain/fields";
import type { Gid, ProductRecord } from "../domain/types";
import type { StudioGateway } from "./gateway";

export const DEMO_SHOP = FIXTURE_SHOP;

type Failure = { match: RegExp; kind: "user_error" | "transport" | "throttle" | "lost_response"; remaining: number };

interface DemoStore {
  products: Map<Gid, ProductRecord>;
  failures: Failure[];
  createdByKey: Map<string, Gid>;
  log: string[];
  /** Files library: a file can be referenced by several products. */
  files: Map<Gid, { alt: string | null; status: "READY" | "FAILED" | "PROCESSING"; filename?: string }>;
}

declare global {
  // eslint-disable-next-line no-var
  var __bumpaDemoStore: DemoStore | undefined;
}

const digest = (v: string) => createHash("sha256").update(v).digest("hex");

function filler(n: number): ProductRecord {
  const families = Object.values(FAMILIES);
  const fam = families[n % families.length];
  const status = n % 7 === 0 ? "ARCHIVED" : n % 3 === 0 ? "DRAFT" : "ACTIVE";
  return {
    id: `gid://shopify/Product/demo-${n}`,
    title: `Demo product ${String(n).padStart(3, "0")} (${fam.name})`,
    handle: `demo-product-${n}`,
    status,
    vendor: "Bumpa Built",
    productType: "",
    descriptionHtml: n % 2 ? "<p>Synthetic demo product.</p>" : "",
    tags: [],
    seoTitle: n % 5 === 0 ? `Demo product ${n} seo title for search` : null,
    seoDescription: null,
    category: null,
    updatedAt: new Date(Date.UTC(2026, 10, 1) + n * 3_600_000).toISOString(),
    publications: status === "ACTIVE" ? [{ id: "gid://shopify/Publication/148499890241", name: "Online Store", isPublished: true }] : [],
    options: [{ id: `gid://shopify/ProductOption/demo-${n}`, name: "Title", position: 1 }],
    media: n % 4 ? [{ id: `gid://shopify/MediaImage/demo-${n}`, alt: n % 8 ? null : "Alt", url: null, status: "READY", mediaContentType: "IMAGE" }] : [],
    metafields: { product_family: fam.id },
    metafieldDigests: {},
    variants: [
      {
        id: `gid://shopify/ProductVariant/demo-${n}-1`,
        position: 1,
        title: "Default Title",
        options: { Title: "Default Title" },
        sku: n % 6 ? `DEMO-${n}` : null,
        barcodes: [],
        price: "9.99",
        compareAtPrice: null,
        availableForSale: true,
        inventoryQuantity: 0,
        mediaId: null,
        imageUrl: null,
        metafields: {},
      },
    ],
  };
}

export function demoStore(): DemoStore {
  if (!globalThis.__bumpaDemoStore) {
    const products = new Map<Gid, ProductRecord>();
    for (const p of buildFixtureProducts()) products.set(p.id, withDigests(p));
    for (let i = 1; i <= 120; i++) {
      const p = filler(i);
      products.set(p.id, p);
    }
    const files = new Map<Gid, { alt: string | null; status: "READY" | "FAILED" | "PROCESSING"; filename?: string }>();
    for (const p of products.values()) for (const m of p.media) files.set(m.id, { alt: m.alt, status: "READY" });
    globalThis.__bumpaDemoStore = { products, failures: [], createdByKey: new Map(), log: [], files };
  }
  return globalThis.__bumpaDemoStore;
}

export function resetDemoStore() {
  globalThis.__bumpaDemoStore = undefined;
}

function withDigests(p: ProductRecord): ProductRecord {
  const d = (mf: Record<string, string | null>) =>
    Object.fromEntries(Object.entries(mf).filter(([, v]) => v !== null).map(([k, v]) => [k, digest(v!)]));
  return { ...p, metafieldDigests: d(p.metafields), variants: p.variants.map((v) => ({ ...v, metafieldDigests: d(v.metafields) })) };
}

/** Queue a simulated failure for the next matching request (used by demo controls and tests). */
export function injectFailure(f: Omit<Failure, "remaining"> & { times?: number }) {
  demoStore().failures.push({ match: f.match, kind: f.kind, remaining: f.times ?? 1 });
}

/** Simulate a native Shopify edit made outside Studio (A10 demo). */
export function simulateNativeEdit(productId: Gid, mutate: (p: ProductRecord) => void) {
  const s = demoStore();
  const p = s.products.get(productId);
  if (!p) return;
  const copy = structuredClone(p);
  mutate(copy);
  copy.updatedAt = new Date().toISOString();
  s.products.set(productId, withDigests(copy));
}

const ALLOWED_PRODUCT_KEYS = new Set(FIELDS.filter((f) => f.source.kind === "metafield" && f.owner === "product").map((f) => (f.source as { key: string }).key));
const ALLOWED_VARIANT_KEYS = new Set(FIELDS.filter((f) => f.source.kind === "metafield" && f.owner === "variant").map((f) => (f.source as { key: string }).key));

/* eslint-disable @typescript-eslint/no-explicit-any */
function demoClient(store: DemoStore): AdminClient {
  const findOwner = (ownerId: string): { product: ProductRecord; variantIdx: number } | null => {
    for (const p of store.products.values()) {
      if (p.id === ownerId) return { product: p, variantIdx: -1 };
      const i = p.variants.findIndex((v) => v.id === ownerId);
      if (i >= 0) return { product: p, variantIdx: i };
    }
    return null;
  };
  return {
    async request(query: string, variables: Record<string, any> = {}): Promise<GraphQLResult> {
      const op = /(?:mutation|query)\s+(\w+)/.exec(query)?.[1] ?? "unknown";
      store.log.push(op);
      const f = store.failures.find((x) => x.match.test(op) && x.remaining > 0);
      let commitThenLose = false;
      if (f) {
        f.remaining--;
        if (f.kind === "transport") throw new TransportError("Simulated network failure", 503);
        if (f.kind === "throttle") return { errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }] };
        if (f.kind === "user_error") {
          const key = { StudioFileCreate: "fileCreate", StudioFileReferences: "fileUpdate", StudioStagedUploadsCreate: "stagedUploadsCreate", StudioMetafieldsSet: "metafieldsSet", StudioVariantsBulkUpdate: "productVariantsBulkUpdate", StudioProductUpdate: "productUpdate", StudioMetafieldsDelete: "metafieldsDelete" }[op] ?? op;
          return { data: { [key]: { userErrors: [{ field: null, message: "Simulated failure: Shopify rejected this request", code: "INTERNAL_ERROR" }] } } };
        }
        if (f.kind === "lost_response") commitThenLose = true;
      }
      const result = apply(op, variables);
      if (commitThenLose) throw new TransportError("Simulated lost response after commit", null);
      return result;
    },
  };

  function apply(op: string, variables: Record<string, any>): GraphQLResult {
    switch (op) {
      case "StudioProductUpdate": {
        const input = variables.product;
        const p = store.products.get(input.id);
        if (!p) return { data: { productUpdate: { product: null, userErrors: [{ field: ["id"], message: "Product does not exist" }] } } };
        const next = structuredClone(p);
        for (const k of ["title", "descriptionHtml", "vendor", "productType"] as const) if (k in input) (next as any)[k] = input[k];
        if (input.seo) {
          if ("title" in input.seo) next.seoTitle = input.seo.title || null;
          if ("description" in input.seo) next.seoDescription = input.seo.description || null;
        }
        if (!next.title.trim()) return { data: { productUpdate: { product: null, userErrors: [{ field: ["title"], message: "Title can't be blank" }] } } };
        next.updatedAt = new Date().toISOString();
        store.products.set(p.id, next);
        return { data: { productUpdate: { product: { id: p.id, updatedAt: next.updatedAt }, userErrors: [] } } };
      }
      case "StudioMetafieldsSet": {
        const inputs: any[] = variables.metafields;
        if (inputs.length > 25) return { data: { metafieldsSet: { metafields: [], userErrors: [{ message: "Exceeded the maximum of 25 metafields", code: "INVALID" }] } } };
        // Atomic: validate all, then apply all.
        const errors: any[] = [];
        inputs.forEach((m, i) => {
          const o = findOwner(m.ownerId);
          if (!o) return errors.push({ field: ["metafields", String(i), "ownerId"], message: "Owner does not exist", code: "INVALID" });
          if (m.namespace !== "custom") return errors.push({ field: ["metafields", String(i)], message: "Namespace not allowed", code: "INVALID" });
          const allowed = o.variantIdx < 0 ? ALLOWED_PRODUCT_KEYS : ALLOWED_VARIANT_KEYS;
          if (!allowed.has(m.key)) return errors.push({ field: ["metafields", String(i), "key"], message: `custom.${m.key} is not a known definition`, code: "INVALID" });
          const owner = o.variantIdx < 0 ? o.product : o.product.variants[o.variantIdx];
          const cur = owner.metafieldDigests?.[m.key] ?? null;
          if (m.compareDigest !== undefined && m.compareDigest !== cur) errors.push({ field: ["metafields", String(i)], message: "The metafield has been modified since it was loaded", code: "STALE_OBJECT" });
        });
        if (errors.length) return { data: { metafieldsSet: { metafields: [], userErrors: errors } } };
        for (const m of inputs) {
          const o = findOwner(m.ownerId)!;
          const p = structuredClone(o.product);
          const owner = o.variantIdx < 0 ? p : p.variants[o.variantIdx];
          owner.metafields[m.key] = m.value;
          owner.metafieldDigests = { ...(owner.metafieldDigests ?? {}), [m.key]: digest(m.value) };
          p.updatedAt = new Date().toISOString();
          store.products.set(p.id, p);
        }
        return { data: { metafieldsSet: { metafields: inputs.map((m) => ({ key: m.key })), userErrors: [] } } };
      }
      case "StudioMetafieldsDelete": {
        for (const m of variables.metafields as any[]) {
          const o = findOwner(m.ownerId);
          if (!o) continue;
          const p = structuredClone(o.product);
          const owner = o.variantIdx < 0 ? p : p.variants[o.variantIdx];
          delete owner.metafields[m.key];
          if (owner.metafieldDigests) delete owner.metafieldDigests[m.key];
          store.products.set(p.id, p);
        }
        return { data: { metafieldsDelete: { deletedMetafields: variables.metafields, userErrors: [] } } };
      }
      case "StudioVariantsBulkUpdate": {
        const p = store.products.get(variables.productId);
        if (!p) return { data: { productVariantsBulkUpdate: { productVariants: [], userErrors: [{ message: "Product does not exist" }] } } };
        const next = structuredClone(p);
        const errors: any[] = [];
        (variables.variants as any[]).forEach((input, i) => {
          const v = next.variants.find((x) => x.id === input.id);
          if (!v) return errors.push({ field: ["variants", String(i), "id"], message: "Variant does not belong to this product", code: "PRODUCT_VARIANT_DOES_NOT_EXIST" });
          if ("price" in input) {
            if (!/^\d+(\.\d{1,2})?$/.test(String(input.price))) return errors.push({ field: ["variants", String(i), "price"], message: "Price is invalid", code: "INVALID_INPUT" });
            v.price = String(input.price);
          }
          if (input.inventoryItem && "sku" in input.inventoryItem) v.sku = input.inventoryItem.sku || null;
          if (input.mediaId) {
            const m = next.media.find((x) => x.id === input.mediaId);
            if (!m) return errors.push({ field: ["variants", String(i), "mediaId"], message: "Media does not exist on this product", code: "INVALID_INPUT" });
            v.mediaId = m.id;
            v.imageUrl = m.url;
          }
          if (input.barcodes) v.barcodes = input.barcodes.map((b: any) => String(b.value));
        });
        // allowPartialUpdates=false: any error means nothing commits.
        if (errors.length) return { data: { productVariantsBulkUpdate: { productVariants: [], userErrors: errors } } };
        next.updatedAt = new Date().toISOString();
        store.products.set(p.id, next);
        return { data: { productVariantsBulkUpdate: { productVariants: variables.variants.map((x: any) => ({ id: x.id })), userErrors: [] } } };
      }
      case "StudioFileUpdate": {
        for (const f of variables.files as any[]) {
          const file = store.files.get(f.id);
          if (file) file.alt = f.alt;
          for (const p of store.products.values()) {
            if (!p.media.some((m) => m.id === f.id)) continue;
            const next = structuredClone(p);
            next.media = next.media.map((m) => (m.id === f.id ? { ...m, alt: f.alt } : m));
            store.products.set(p.id, next);
          }
        }
        return { data: { fileUpdate: { files: variables.files, userErrors: [] } } };
      }
      case "StudioStagedUploadsCreate": {
        const targets = (variables.input as any[]).map((i) => ({ url: "https://demo.invalid/staged-upload", resourceUrl: `https://demo.invalid/staged/${encodeURIComponent(i.filename)}`, parameters: [] }));
        return { data: { stagedUploadsCreate: { stagedTargets: targets, userErrors: [] } } };
      }
      case "StudioFileCreate": {
        const out = (variables.files as any[]).map((f) => {
          const id = `gid://shopify/MediaImage/demo-file-${store.files.size + 1}`;
          // A source named *broken* simulates Shopify failing to process the file.
          store.files.set(id, { alt: f.alt ?? null, status: /broken/i.test(f.originalSource) ? "FAILED" : "READY", filename: f.filename });
          return { id, fileStatus: store.files.get(id)!.status, alt: f.alt ?? null };
        });
        return { data: { fileCreate: { files: out, userErrors: [] } } };
      }
      case "StudioFileReferences": {
        const errs: any[] = [];
        for (const f of variables.files as any[]) {
          const file = store.files.get(f.id);
          if (!file) {
            errs.push({ field: ["files"], message: "File does not exist", code: "FILE_DOES_NOT_EXIST" });
            continue;
          }
          for (const pid of f.referencesToAdd ?? []) {
            const p = store.products.get(pid);
            if (!p || p.media.some((m) => m.id === f.id)) continue;
            const next = structuredClone(p);
            next.media.push({ id: f.id, alt: file.alt, url: null, status: file.status, mediaContentType: "IMAGE" });
            next.updatedAt = new Date().toISOString();
            store.products.set(pid, next);
          }
          for (const pid of f.referencesToRemove ?? []) {
            const p = store.products.get(pid);
            if (!p) continue;
            const next = structuredClone(p);
            next.media = next.media.filter((m) => m.id !== f.id);
            next.variants = next.variants.map((v) => (v.mediaId === f.id ? { ...v, mediaId: null } : v));
            next.updatedAt = new Date().toISOString();
            store.products.set(pid, next);
          }
        }
        return { data: { fileUpdate: { files: errs.length ? [] : variables.files.map((f: any) => ({ id: f.id, fileStatus: store.files.get(f.id)?.status })), userErrors: errs } } };
      }
      case "StudioFilesByName": {
        const name = String(variables.query).replace(/^filename:/, "").replace(/"/g, "");
        const hit = [...store.files.entries()].find(([, f]) => f.filename === name);
        return { data: { files: { nodes: hit ? [{ id: hit[0], fileStatus: hit[1].status }] : [] } } };
      }
      case "StudioFileStatus": {
        const f = store.files.get(variables.id);
        return { data: { node: f ? { id: variables.id, fileStatus: f.status } : null } };
      }
      default:
        return { errors: [{ message: `Demo client does not implement ${op}` }] };
    }
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function demoGateway(): StudioGateway {
  const store = demoStore();
  return {
    mode: "demo",
    shop: DEMO_SHOP,
    client: demoClient(store),
    async getProduct(id) {
      const p = store.products.get(id);
      return p ? structuredClone(p) : null;
    },
    async listProductIds(after, first) {
      const all = [...store.products.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => p.id);
      const start = after ? all.indexOf(after) + 1 : 0;
      const ids = all.slice(start, start + first);
      return { ids, endCursor: ids.at(-1) ?? null, hasNextPage: start + first < all.length };
    },
    async referenceData() {
      return { families: FAMILIES, brands: BRANDS, divisions: DIVISIONS };
    },
    async definitions() {
      // Mirrors the dev store on 2026-12-14: only reused definitions exist.
      const existing = FIELDS.filter((f) => f.source.kind === "metafield" && (f.status === "reuse" || f.status === "reuse_differs"));
      const counts: Record<string, number> = { product_family: 243, tagline: 3, wholesale_eligible: 1, sales_channel: 1, category: 202, variant_format: 203, design_theme: 97 };
      return {
        metafields: [
          ...existing.map((f) => {
            const key = (f.source as { key: string }).key;
            return { owner: f.owner as "product" | "variant", key, type: f.type, storefrontAccess: "PUBLIC_READ", count: counts[key] ?? 0, choices: f.choices };
          }),
          { owner: "variant" as const, key: "variant_group", type: "single_line_text_field", storefrontAccess: "PUBLIC_READ", count: 202 },
        ],
        metaobjectTypes: ["product_family", "brand", "division", "material", "retailer_finder"],
      };
    },
    async findDuplicateCandidates(title) {
      const t = title.trim().toLowerCase();
      return [...store.products.values()]
        .filter((p) => p.title.toLowerCase().includes(t) || t.includes(p.title.toLowerCase()))
        .slice(0, 10)
        .map((p) => ({ id: p.id, title: p.title, handle: p.handle, status: p.status }));
    },
    async createDraft(title, familyId, key) {
      const existing = store.createdByKey.get(key);
      if (existing) return { id: existing };
      if (!title.trim()) return { error: "Title can't be blank" };
      const n = store.products.size + 1000;
      const p = filler(n);
      p.title = title.trim();
      p.handle = title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
      p.status = "DRAFT";
      p.publications = [];
      p.media = [];
      p.metafields = { product_family: familyId };
      p.updatedAt = new Date().toISOString();
      store.products.set(p.id, withDigests(p));
      store.createdByKey.set(key, p.id);
      return { id: p.id };
    },
  };
}
