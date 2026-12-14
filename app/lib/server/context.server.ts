// Request context: who is acting, on which shop, through which gateway, with
// which Studio capabilities. Every loader and action calls getStudioContext
// first; nothing reads Shopify or the database without it.

import { randomUUID } from "node:crypto";
import prisma from "../../db.server";
import { capabilitiesFor, isBootstrapAdmin, parseBootstrapAllowlist, ROLES, type Capability, type Role } from "../domain/roles";
import type { StudioGateway } from "./gateway";
import { demoGateway, DEMO_SHOP } from "./demoGateway.server";
import { liveGateway, type ShopifyAdminApi } from "./liveGateway.server";

export interface StudioContext {
  mode: "live" | "demo";
  shop: string;
  userId: string;
  userName: string;
  roles: Role[];
  caps: Set<Capability>;
  gateway: StudioGateway;
  correlationId: string;
  readOnly: { on: boolean; reason: string | null };
}

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1";
}

export const DEMO_ROLE_COOKIE = "studio_demo_roles";

function demoRolesFromRequest(request: Request): Role[] {
  const cookie = request.headers.get("cookie") ?? "";
  const m = new RegExp(`${DEMO_ROLE_COOKIE}=([^;]+)`).exec(cookie);
  const raw = m ? decodeURIComponent(m[1]).split(",") : ["merchandiser", "catalog_manager", "reviewer", "wholesale_editor", "administrator"];
  return raw.filter((r): r is Role => (ROLES as string[]).includes(r));
}

export async function rolesFor(shop: string, userId: string): Promise<Role[]> {
  const row = await prisma.staffRole.findUnique({ where: { shop_userId: { shop, userId } } });
  const roles = (row?.roles ?? []).filter((r): r is Role => (ROLES as string[]).includes(r));
  // Deployment-controlled bootstrap: the first administrator comes from env, not from the database.
  if (isBootstrapAdmin(parseBootstrapAllowlist(process.env.STUDIO_BOOTSTRAP_ADMINS), shop, userId) && !roles.includes("administrator")) {
    roles.push("administrator");
  }
  return roles;
}

async function readOnlyFor(shop: string) {
  if (process.env.STUDIO_READ_ONLY === "1") return { on: true, reason: "Emergency read-only flag is set for this deployment" };
  const s = await prisma.appSetting.findUnique({ where: { shop } });
  return { on: !!s?.readOnly, reason: s?.readOnlyReason ?? null };
}

export async function getStudioContext(request: Request): Promise<StudioContext> {
  const correlationId = request.headers.get("x-correlation-id") ?? randomUUID();
  if (isDemoMode()) {
    const roles = demoRolesFromRequest(request);
    return {
      mode: "demo",
      shop: DEMO_SHOP,
      userId: "demo-user",
      userName: "Demo user",
      roles,
      caps: capabilitiesFor(roles),
      gateway: demoGateway(),
      correlationId,
      readOnly: await readOnlyFor(DEMO_SHOP),
    };
  }
  // Imported lazily so demo mode runs without Shopify credentials.
  const { authenticate } = await import("../../shopify.server");
  const { admin, session } = await authenticate.admin(request);
  const user = session.onlineAccessInfo?.associated_user;
  const userId = user?.id ? String(user.id) : "";
  if (!userId) throw new Response("An online staff session is required", { status: 401 });
  const roles = await rolesFor(session.shop, userId);
  return {
    mode: "live",
    shop: session.shop,
    userId,
    userName: [user?.first_name, user?.last_name].filter(Boolean).join(" ") || `Staff ${userId}`,
    roles,
    caps: capabilitiesFor(roles),
    gateway: liveGateway(session.shop, admin as unknown as ShopifyAdminApi),
    correlationId,
    readOnly: await readOnlyFor(session.shop),
  };
}

/** Throws a 403 Response with a recovery path when a capability is missing. */
export function requireCap(ctx: StudioContext, cap: Capability): void {
  if (!ctx.caps.has(cap)) {
    throw new Response(
      JSON.stringify({
        error: "permission_denied",
        capability: cap,
        message: `You don't have permission for this (${cap}). Ask a Product Studio administrator to grant a role that includes it in Settings → Roles.`,
      }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  }
}

export function requireWritable(ctx: StudioContext): void {
  if (ctx.readOnly.on) {
    throw new Response(JSON.stringify({ error: "read_only", message: ctx.readOnly.reason ?? "Product Studio is in read-only mode" }), {
      status: 423,
      headers: { "Content-Type": "application/json" },
    });
  }
}
