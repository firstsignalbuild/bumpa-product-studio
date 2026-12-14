// Background worker: drains the webhook sync queue, runs confirmed bulk jobs
// and does a nightly reconcile of the catalog index. Uses the app's offline
// token for each installed shop (unauthenticated.admin), never a user token.
// Bulk jobs still recheck the initiating user's Studio role before each target.
//
//   npm run worker            # loop forever
//   npm run worker -- --once  # one pass, then exit (cron / tests)

import prisma from "../app/db.server";
import { processJob } from "../app/lib/server/bulk.server";
import { rebuildIndex } from "../app/lib/server/catalog.server";
import { demoGateway, DEMO_SHOP } from "../app/lib/server/demoGateway.server";
import type { StudioGateway } from "../app/lib/server/gateway";
import { liveGateway } from "../app/lib/server/liveGateway.server";
import { drainSyncQueue } from "../app/lib/server/webhooks.server";
import { arg } from "./guard";

const RECONCILE_EVERY_MS = 24 * 3_600_000;
const PASS_INTERVAL_MS = 5_000;

async function gatewayFor(shop: string): Promise<StudioGateway | null> {
  if (process.env.DEMO_MODE === "1") return shop === DEMO_SHOP ? demoGateway() : null;
  const { unauthenticated } = await import("../app/shopify.server");
  try {
    const { admin } = await unauthenticated.admin(shop);
    return liveGateway(shop, admin);
  } catch {
    return null; // no offline session: the shop uninstalled or never finished install
  }
}

async function shops(): Promise<string[]> {
  if (process.env.DEMO_MODE === "1") return [DEMO_SHOP];
  const rows = await prisma.session.findMany({ where: { isOnline: false }, select: { shop: true }, distinct: ["shop"] });
  return rows.map((r) => r.shop);
}

async function reconcileIfDue(shop: string, gw: StudioGateway) {
  const state = await prisma.indexState.findUnique({ where: { shop } });
  const last = state?.lastSyncAt?.getTime() ?? 0;
  if (Date.now() - last < RECONCILE_EVERY_MS) return;
  const r = await rebuildIndex(gw);
  console.log(`[worker] ${shop} reconcile: ${r.indexed} indexed, ${r.removed} removed`);
}

export async function onePass() {
  for (const shop of await shops()) {
    const gw = await gatewayFor(shop);
    if (!gw) continue;
    const drained = await drainSyncQueue(gw);
    if (drained) console.log(`[worker] ${shop} refreshed ${drained} product(s)`);
    const jobs = await prisma.bulkJob.findMany({ where: { shop, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "asc" }, take: 3 });
    for (const j of jobs) {
      await processJob(j.id, gw);
      console.log(`[worker] ${shop} job ${j.id} processed`);
    }
    await reconcileIfDue(shop, gw);
  }
}

async function main() {
  const once = arg("once") === "true";
  do {
    try {
      await onePass();
    } catch (e) {
      console.error("[worker] pass failed:", e instanceof Error ? e.message : e);
    }
    if (!once) await new Promise((r) => setTimeout(r, PASS_INTERVAL_MS));
  } while (!once);
  await prisma.$disconnect();
}

main();
