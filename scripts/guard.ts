// Shared safety guard for every script that can talk to Shopify.
// Production (bumpabuilt.com and its myshopify domain) is refused outright, and
// a shop must also be listed in STUDIO_ALLOWED_SHOPS before any script runs.

const PRODUCTION = [/bumpabuilt/i];

export function assertShopAllowed(shop: string | undefined): string {
  if (!shop) throw new Error("Pass --shop=<name>.myshopify.com");
  if (PRODUCTION.some((r) => r.test(shop))) throw new Error(`Refusing to run against ${shop}: production is off limits for scripts.`);
  const allowed = (process.env.STUDIO_ALLOWED_SHOPS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(shop)) throw new Error(`${shop} is not in STUDIO_ALLOWED_SHOPS. Add it deliberately before running this script.`);
  return shop;
}

export function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return undefined;
  return hit.includes("=") ? hit.split("=").slice(1).join("=") : "true";
}
