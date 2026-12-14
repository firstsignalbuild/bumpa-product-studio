import { useEffect } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, Link, redirect, useLoaderData, useRevalidator } from "react-router";
import prisma from "../db.server";
import { getStudioContext, requireCap } from "../lib/server/context.server";
import { cancelJob, confirmJob, processJob, retryJob } from "../lib/server/bulk.server";
import { FIELD_BY_ID } from "../lib/domain/fields";
import type { DirtyChange } from "../lib/domain/writePlan";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "catalog.read");
  const job = await prisma.bulkJob.findFirst({ where: { id: params.id, shop: ctx.shop }, include: { targets: { orderBy: { label: "asc" } } } });
  if (!job) throw new Response("Job not found", { status: 404 });
  const counts: Record<string, number> = {};
  for (const t of job.targets) counts[t.status] = (counts[t.status] ?? 0) + 1;
  const pendingChanges = job.targets.filter((t) => t.status === "pending").flatMap((t) => (t.before as unknown as DirtyChange[]) ?? []);
  return {
    mode: ctx.mode,
    canRun: ctx.caps.has("bulk.run"),
    job: { ...job, createdAt: job.createdAt.toISOString(), updatedAt: job.updatedAt.toISOString(), targets: job.targets.map((t) => ({ id: t.id, productId: t.productId, label: t.label, status: t.status, message: t.message, changes: (t.before as unknown as DirtyChange[]) ?? [] })) },
    counts,
    changeCount: pendingChanges.length,
    liveTargets: (
      await prisma.catalogIndex.count({ where: { shop: ctx.shop, productId: { in: job.targets.filter((t) => t.status === "pending").map((t) => t.productId) }, status: "ACTIVE" } })
    ),
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const id = params.id!;
  if (intent === "confirm") {
    await confirmJob(ctx, id);
    // Demo runs the job in-process; live jobs are picked up by the worker (npm run worker).
    if (ctx.mode === "demo") void processJob(id, ctx.gateway, { recheck: false });
  } else if (intent === "cancel") await cancelJob(ctx, id);
  else if (intent === "retry") {
    await retryJob(ctx, id);
    if (ctx.mode === "demo") void processJob(id, ctx.gateway, { recheck: false });
  }
  return redirect(`/app/jobs/${id}`);
};

export default function JobDetail() {
  const { job, counts, changeCount, liveTargets, canRun, mode } = useLoaderData<typeof loader>();
  const rv = useRevalidator();
  const active = ["queued", "running"].includes(job.status);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => rv.revalidate(), 1500);
    return () => clearInterval(t);
  }, [active, rv]);
  const params = job.params as Record<string, unknown>;
  return (
    <s-page heading={`Bulk job: ${job.kind.replace("_", " ")}`}>
      <s-section>
        <p>
          <Link to="/app/jobs">All jobs</Link>
        </p>
        <p>
          Status: <strong>{job.status.replace("_", " ")}</strong>
          {mode === "demo" ? " (simulated, nothing is sent to Shopify)" : ""}. Parameters: {JSON.stringify(params)}. Currency: USD (shop currency).
        </p>
        <p>
          Frozen target list: {job.total} product(s). Pending {counts.pending ?? 0}, excluded {counts.excluded ?? 0}, saved {counts.saved ?? 0}, failed {counts.failed ?? 0}, conflicted {counts.conflicted ?? 0},
          skipped {counts.skipped ?? 0}.
        </p>
        {job.status === "dry_run" && (
          <s-banner tone="warning" heading="Dry run. Nothing has been written yet.">
            Confirming writes {changeCount} field change(s) to {counts.pending ?? 0} product(s). {liveTargets} of them are active and may be live, so the storefront changes as each product saves. Each product is
            a separate commit; there is no all-or-nothing rollback.
          </s-banner>
        )}
        {canRun && (
          <s-stack direction="inline" gap="base">
            {job.status === "dry_run" && (
              <Form method="post">
                <input type="hidden" name="intent" value="confirm" />
                <s-button type="submit" variant="primary" disabled={!counts.pending || undefined}>
                  Confirm and run on {counts.pending ?? 0} product(s)
                </s-button>
              </Form>
            )}
            {["dry_run", "queued", "running"].includes(job.status) && (
              <Form method="post">
                <input type="hidden" name="intent" value="cancel" />
                <s-button type="submit" tone="critical">
                  Cancel
                </s-button>
              </Form>
            )}
            {["partial", "failed"].includes(job.status) && (counts.failed ?? 0) > 0 && (
              <Form method="post">
                <input type="hidden" name="intent" value="retry" />
                <s-button type="submit">Retry {counts.failed} failed</s-button>
              </Form>
            )}
            <s-button variant="tertiary" href={`/app/jobs/${job.id}/report`}>
              Download failure report (CSV)
            </s-button>
          </s-stack>
        )}
      </s-section>
      <s-section padding="none">
        <table className="studio-grid" aria-label="Targets">
          <thead>
            <tr>
              <th>Product</th>
              <th>Status</th>
              <th>Changes</th>
              <th>Message</th>
            </tr>
          </thead>
          <tbody>
            {job.targets.map((t) => (
              <tr key={t.id}>
                <td>
                  <Link to={`/app/products/${encodeURIComponent(t.productId)}`}>{t.label}</Link>
                </td>
                <td>{t.status}</td>
                <td>
                  {t.changes.length
                    ? `${t.changes.length} × ${FIELD_BY_ID[t.changes[0].fieldId]?.label ?? t.changes[0].fieldId}: ${t.changes[0].before ?? "—"} → ${t.changes[0].after ?? "—"}${t.changes.length > 1 ? " …" : ""}`
                    : "—"}
                </td>
                <td>{t.message ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </s-section>
    </s-page>
  );
}
