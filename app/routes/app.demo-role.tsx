import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { DEMO_ROLE_COOKIE, isDemoMode } from "../lib/server/context.server";
import { ROLES } from "../lib/domain/roles";

// Demo only: choose which Studio roles the demo user holds, to exercise permission paths.
export const action = async ({ request }: ActionFunctionArgs) => {
  if (!isDemoMode()) throw new Response("Not found", { status: 404 });
  const form = await request.formData();
  const roles = form.getAll("roles").map(String).filter((r) => (ROLES as string[]).includes(r));
  return redirect(request.headers.get("referer") ?? "/app", {
    headers: { "Set-Cookie": `${DEMO_ROLE_COOKIE}=${encodeURIComponent(roles.join(","))}; Path=/; SameSite=Lax; HttpOnly` },
  });
};
