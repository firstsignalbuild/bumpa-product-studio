// Section 2 roles and capabilities. Combined roles are allowed; anything not
// granted is denied. Shopify's own permission for the current user is checked
// separately on every request (see server/context.server.ts).

export type Role = "viewer" | "merchandiser" | "catalog_manager" | "wholesale_editor" | "reviewer" | "administrator";
export const ROLES: Role[] = ["viewer", "merchandiser", "catalog_manager", "wholesale_editor", "reviewer", "administrator"];

export type Capability =
  | "catalog.read"
  | "preview.public"
  | "preview.draft"
  | "content.edit"
  | "draft.create"
  | "review.submit"
  | "review.decide"
  | "sku.edit"
  | "pricing.read"
  | "pricing.edit"
  | "bulk.run"
  | "wholesale.read"
  | "wholesale.edit"
  | "partner.files"
  | "safety.edit"
  | "roles.manage"
  | "templates.manage"
  | "integrations.manage"
  | "audit.read";

export const ROLE_CAPABILITIES: Record<Role, Capability[]> = {
  viewer: ["catalog.read", "preview.public"],
  merchandiser: ["catalog.read", "preview.public", "preview.draft", "content.edit", "draft.create", "review.submit"],
  catalog_manager: ["catalog.read", "preview.public", "preview.draft", "content.edit", "sku.edit", "pricing.read", "pricing.edit", "bulk.run"],
  wholesale_editor: ["catalog.read", "preview.public", "wholesale.read", "wholesale.edit", "partner.files"],
  // Reviewer can approve source-backed information including safety; cannot bypass checks.
  reviewer: ["catalog.read", "preview.public", "preview.draft", "review.decide", "safety.edit", "pricing.read", "wholesale.read"],
  administrator: ["catalog.read", "preview.public", "roles.manage", "templates.manage", "integrations.manage", "audit.read"],
};

export function capabilitiesFor(roles: Role[]): Set<Capability> {
  return new Set(roles.flatMap((r) => ROLE_CAPABILITIES[r] ?? []));
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(public readonly capability: Capability) {
    super(`You don't have permission to do this (${capability}). Ask a Product Studio administrator to grant it.`);
  }
}

export function assertCan(caps: Set<Capability>, cap: Capability): void {
  if (!caps.has(cap)) throw new ForbiddenError(cap);
}

/** Bootstrap allowlist: "shop.myshopify.com:userId,..." from deployment config. */
export function parseBootstrapAllowlist(raw: string | undefined): { shop: string; userId: string }[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.lastIndexOf(":");
      return { shop: s.slice(0, i), userId: s.slice(i + 1) };
    })
    .filter((x) => x.shop && x.userId);
}

export function isBootstrapAdmin(allow: { shop: string; userId: string }[], shop: string, userId: string): boolean {
  return allow.some((a) => a.shop === shop && a.userId === userId);
}
