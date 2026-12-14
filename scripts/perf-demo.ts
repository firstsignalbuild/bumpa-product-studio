// Performance check in demo mode: grow the in-memory catalog to N products,
// rebuild the index, then time catalog pages, counts and the Pocket Bippits
// editor load. SIMULATED: no Shopify latency is included.
//   DEMO_MODE=1 npm run perf -- --n=1000

import prisma from "../app/db.server";
import { rebuildIndex, queryCatalog, countViews } from "../app/lib/server/catalog.server";
import { demoGateway, demoStore, DEMO_SHOP } from "../app/lib/server/demoGateway.server";
import { POCKET_BIPPITS_ID } from "../fixtures/devstore";
import { arg } from "./guard";

async function time<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t = performance.now();
  const r = await fn();
  console.log(`${label}: ${Math.round(performance.now() - t)} ms`);
  return r;
}

async function main() {
  if (process.env.DEMO_MODE !== "1") throw new Error("perf-demo only runs with DEMO_MODE=1");
  const n = Number(arg("n") ?? 1000);
  const store = demoStore();
  const template = [...store.products.values()].find((p) => p.id.includes("demo-1"))!;
  for (let i = store.products.size; i < n; i++) {
    const p = structuredClone(template);
    p.id = `gid://shopify/Product/perf-${i}`;
    p.title = `Perf product ${i}`;
    p.variants = p.variants.map((v) => ({ ...v, id: `gid://shopify/ProductVariant/perf-${i}`, sku: `PERF-${i}` }));
    store.products.set(p.id, p);
  }
  const gw = demoGateway();
  await time(`rebuild index (${store.products.size} products)`, () => rebuildIndex(gw));
  const page = await time("catalog first page", () => queryCatalog(DEMO_SHOP, { view: "all" }, null));
  await time("catalog next page", () => queryCatalog(DEMO_SHOP, { view: "all" }, page.nextCursor));
  await time("saved view counts", () => countViews(DEMO_SHOP, { view: "all" }));
  await time("Pocket Bippits load (90 variants)", () => gw.getProduct(POCKET_BIPPITS_ID));
  await prisma.$disconnect();
}

main();
