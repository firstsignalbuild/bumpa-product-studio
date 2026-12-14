import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData } from "react-router";
import prisma from "../db.server";
import { getStudioContext, requireCap } from "../lib/server/context.server";
import { audit } from "../lib/server/audit.server";
import { ROLES, ROLE_CAPABILITIES, type Role } from "../lib/domain/roles";
import { schemaDryRun } from "../lib/server/schema.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "catalog.read");
  const isAdmin = ctx.caps.has("roles.manage");
  const [roles, setting, warnings, auditRows, dry] = await Promise.all([
    isAdmin ? prisma.staffRole.findMany({ where: { shop: ctx.shop }, orderBy: { updatedAt: "desc" } }) : [],
    prisma.appSetting.findUnique({ where: { shop: ctx.shop } }),
    prisma.warningEntry.findMany({ where: { shop: ctx.shop }, orderBy: { code: "asc" } }),
    ctx.caps.has("audit.read") ? prisma.auditLog.findMany({ where: { shop: ctx.shop }, orderBy: { createdAt: "desc" }, take: 50 }) : [],
    schemaDryRun(ctx.gateway),
  ]);
  return {
    mode: ctx.mode,
    me: { id: ctx.userId, roles: ctx.roles },
    caps: [...ctx.caps],
    roles: roles.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString(), createdAt: r.createdAt.toISOString() })),
    setting,
    warnings: warnings.map((w) => ({ ...w, createdAt: w.createdAt.toISOString() })),
    audit: auditRows.map((a) => ({ id: a.id, at: a.createdAt.toISOString(), actor: a.actor, resource: a.resource, action: a.action, result: a.result, keys: a.changedKeys })),
    dry,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const form = await request.formData();
  const intent = String(form.get("intent"));
  if (intent === "roles") {
    requireCap(ctx, "roles.manage");
    const userId = String(form.get("userId")).trim();
    const roles = form.getAll("roles").map(String).filter((r): r is Role => (ROLES as string[]).includes(r));
    if (!userId) throw new Response("User ID is required", { status: 400 });
    const before = await prisma.staffRole.findUnique({ where: { shop_userId: { shop: ctx.shop, userId } } });
    await prisma.staffRole.upsert({
      where: { shop_userId: { shop: ctx.shop, userId } },
      create: { shop: ctx.shop, userId, userName: String(form.get("userName") || "") || null, roles, grantedBy: ctx.userId },
      update: { roles, grantedBy: ctx.userId, userName: String(form.get("userName") || "") || undefined },
    });
    await audit(ctx, { resource: `staff:${userId}`, action: "roles.change", changedKeys: ["roles"], result: "saved", detail: { before: before?.roles ?? [], after: roles } });
  } else if (intent === "readonly") {
    requireCap(ctx, "integrations.manage");
    const on = form.get("on") === "true";
    await prisma.appSetting.upsert({ where: { shop: ctx.shop }, create: { shop: ctx.shop, readOnly: on, readOnlyReason: String(form.get("reason") || "") || null }, update: { readOnly: on, readOnlyReason: String(form.get("reason") || "") || null } });
    await audit(ctx, { resource: "settings", action: on ? "readonly.on" : "readonly.off", result: "saved" });
  } else if (intent === "warning_add") {
    requireCap(ctx, "templates.manage");
    const code = String(form.get("code")).trim();
    const text = String(form.get("text")).trim();
    if (!code || !text) throw new Response("Code and text are required", { status: 400 });
    // New entries start unapproved. A reviewer approves them before they can be linked to products.
    await prisma.warningEntry.create({ data: { shop: ctx.shop, code, text } });
    await audit(ctx, { resource: `warning:${code}`, action: "warning.add", result: "saved" });
  } else if (intent === "warning_approve") {
    requireCap(ctx, "review.decide");
    const id = String(form.get("id"));
    await prisma.warningEntry.updateMany({ where: { id, shop: ctx.shop, approved: false }, data: { approved: true, approvedBy: ctx.userId } });
    await audit(ctx, { resource: `warning:${id}`, action: "warning.approve", result: "saved" });
  } else if (intent === "wholesale_settings") {
    requireCap(ctx, "integrations.manage");
    const docs = String(form.get("docs") || "").split(",").map((s) => s.trim()).filter(Boolean);
    const endpoints = String(form.get("endpoints") || "").split(/\s+/).map((s) => s.trim()).filter((s) => s.startsWith("https://"));
    const data = { wholesaleDocs: docs, requirePackagingMedia: form.get("packaging") === "on", requireDisplayMedia: form.get("display") === "on", cacheEndpoints: endpoints };
    await prisma.appSetting.upsert({ where: { shop: ctx.shop }, create: { shop: ctx.shop, ...data }, update: data });
    await audit(ctx, { resource: "settings", action: "settings.update", changedKeys: Object.keys(data), result: "saved" });
  } else {
    throw new Response("Unknown action", { status: 400 });
  }
  return { ok: true };
};

export default function Settings() {
  const d = useLoaderData<typeof loader>();
  const caps = new Set(d.caps);
  return (
    <s-page heading="Settings">
      <s-section heading="Your access">
        <s-paragraph>
          Staff ID {d.me.id}. Roles: {d.me.roles.length ? d.me.roles.join(", ") : "none (read access is denied until an administrator grants a role)"}.
        </s-paragraph>
      </s-section>

      {caps.has("roles.manage") && (
        <s-section heading="Roles">
          <s-paragraph>
            Combined roles are allowed. Anything not granted is denied. The first administrator comes from the STUDIO_BOOTSTRAP_ADMINS deployment setting. Every change is logged. Shopify staff permissions
            still apply on top of these roles.
          </s-paragraph>
          <table className="studio-grid">
            <thead>
              <tr>
                <th>Staff</th>
                <th>Roles</th>
                <th>Granted by</th>
              </tr>
            </thead>
            <tbody>
              {d.roles.map((r) => (
                <tr key={r.id}>
                  <td>
                    {r.userName ?? ""} ({r.userId})
                  </td>
                  <td>{r.roles.join(", ")}</td>
                  <td>{r.grantedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Form method="post">
            <input type="hidden" name="intent" value="roles" />
            <s-stack direction="inline" gap="base" alignItems="end">
              <s-text-field label="Shopify staff user ID" name="userId" required />
              <s-text-field label="Name (optional)" name="userName" />
              {ROLES.map((r) => (
                <label key={r} title={ROLE_CAPABILITIES[r].join(", ")}>
                  <input type="checkbox" name="roles" value={r} /> {r.replace("_", " ")}
                </label>
              ))}
              <s-button type="submit">Save roles</s-button>
            </s-stack>
          </Form>
        </s-section>
      )}

      <s-section heading="Warning library">
        <s-paragraph>Only approved entries can be written to a product's public warning text. Studio never generates warning text. To change an approved entry, add a new one and move products to it.</s-paragraph>
        <ul>
          {d.warnings.map((w) => (
            <li key={w.id}>
              <strong>{w.code}</strong>: {w.text} — {w.approved ? `approved by ${w.approvedBy}` : "awaiting approval"}
              {!w.approved && caps.has("review.decide") && (
                <Form method="post" style={{ display: "inline" }}>
                  <input type="hidden" name="intent" value="warning_approve" />
                  <input type="hidden" name="id" value={w.id} />
                  <button type="submit">Approve</button>
                </Form>
              )}
            </li>
          ))}
        </ul>
        {caps.has("templates.manage") && (
          <Form method="post">
            <input type="hidden" name="intent" value="warning_add" />
            <s-stack direction="inline" gap="base" alignItems="end">
              <s-text-field label="Code" name="code" placeholder="SMALL_PARTS" />
              <s-text-area label="Exact public text (from your compliance source)" name="text" />
              <s-button type="submit">Add for approval</s-button>
            </s-stack>
          </Form>
        )}
      </s-section>

      {caps.has("integrations.manage") && (
        <s-section heading="Operations">
          <Form method="post">
            <input type="hidden" name="intent" value="readonly" />
            <input type="hidden" name="on" value={d.setting?.readOnly ? "false" : "true"} />
            <s-stack direction="inline" gap="base" alignItems="end">
              <s-text-field label="Reason" name="reason" defaultValue={d.setting?.readOnlyReason ?? ""} />
              <s-button type="submit" tone={d.setting?.readOnly ? undefined : "critical"}>
                {d.setting?.readOnly ? "Turn off emergency read-only" : "Turn on emergency read-only"}
              </s-button>
            </s-stack>
          </Form>
          <Form method="post">
            <input type="hidden" name="intent" value="wholesale_settings" />
            <s-stack direction="block" gap="base">
              <s-text-field label="Required wholesale documents (comma separated)" name="docs" defaultValue={(d.setting?.wholesaleDocs ?? ["sell_sheet"]).join(", ")} />
              <label>
                <input type="checkbox" name="packaging" defaultChecked={d.setting?.requirePackagingMedia} /> Wholesale requires a packaging image
              </label>
              <label>
                <input type="checkbox" name="display" defaultChecked={d.setting?.requireDisplayMedia} /> Wholesale requires a retail display image
              </label>
              <s-text-area label="Storefront cache invalidation endpoints (https, one per line)" name="endpoints" defaultValue={(d.setting?.cacheEndpoints ?? []).join("\n")} />
              <s-button type="submit">Save</s-button>
            </s-stack>
          </Form>
        </s-section>
      )}

      <s-section heading="Schema dry run (read-only)">
        <s-paragraph>
          Compares the field map with the store's definitions. Nothing is created from here; provisioning runs separately after approval (see docs/schema-dry-run.md).
          {d.mode === "demo" ? " In demo mode this compares against the definitions captured from the dev store." : ""}
        </s-paragraph>
        <table className="studio-grid">
          <thead>
            <tr>
              <th>Field</th>
              <th>Owner</th>
              <th>Backing field</th>
              <th>Map status</th>
              <th>Store</th>
              <th>Planned action</th>
            </tr>
          </thead>
          <tbody>
            {d.dry.rows.map((r) => (
              <tr key={`${r.owner}:${r.key}`}>
                <td>{r.label}</td>
                <td>{r.owner}</td>
                <td>custom.{r.key}</td>
                <td>{r.status}</td>
                <td>{r.store}</td>
                <td>{r.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.dry.conflicts.length > 0 && (
          <s-banner tone="warning" heading="Conflicts">
            {d.dry.conflicts.map((c) => (
              <div key={c}>{c}</div>
            ))}
          </s-banner>
        )}
      </s-section>

      {caps.has("audit.read") && (
        <s-section heading="Audit log (latest 50)">
          <table className="studio-grid">
            <thead>
              <tr>
                <th>When</th>
                <th>Actor</th>
                <th>Resource</th>
                <th>Action</th>
                <th>Keys</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {d.audit.map((a) => (
                <tr key={a.id}>
                  <td>{new Date(a.at).toLocaleString()}</td>
                  <td>{a.actor}</td>
                  <td>{a.resource}</td>
                  <td>{a.action}</td>
                  <td>{a.keys.join(", ")}</td>
                  <td>{a.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </s-section>
      )}
    </s-page>
  );
}
