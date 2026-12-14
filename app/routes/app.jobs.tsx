import type { LoaderFunctionArgs } from "react-router";
import { Link, Outlet, useLoaderData, useMatches } from "react-router";
import prisma from "../db.server";
import { getStudioContext, requireCap } from "../lib/server/context.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "catalog.read");
  const jobs = await prisma.bulkJob.findMany({ where: { shop: ctx.shop }, orderBy: { createdAt: "desc" }, take: 50 });
  return { jobs: jobs.map((j) => ({ ...j, createdAt: j.createdAt.toISOString(), updatedAt: j.updatedAt.toISOString() })) };
};

export default function Jobs() {
  const { jobs } = useLoaderData<typeof loader>();
  const matches = useMatches();
  if (matches.some((m) => m.id.includes("jobs.$id"))) return <Outlet />;
  return (
    <s-page heading="Bulk jobs">
      <s-section padding="none">
        {jobs.length === 0 ? (
          <s-box padding="large">
            <s-paragraph>No bulk jobs yet. Select products in the catalog to start a dry run.</s-paragraph>
          </s-box>
        ) : (
          <table className="studio-grid" aria-label="Bulk jobs">
            <thead>
              <tr>
                <th>Created</th>
                <th>Action</th>
                <th>Status</th>
                <th>Targets</th>
                <th>Saved</th>
                <th>Failed</th>
                <th>Conflicted</th>
                <th>Skipped or excluded</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>
                    <Link to={`/app/jobs/${j.id}`}>{new Date(j.createdAt).toLocaleString()}</Link>
                  </td>
                  <td>{j.kind.replace("_", " ")}</td>
                  <td>{j.status.replace("_", " ")}</td>
                  <td>{j.total}</td>
                  <td>{j.saved}</td>
                  <td>{j.failed}</td>
                  <td>{j.conflicted}</td>
                  <td>{j.skipped}</td>
                  <td>{j.actorName ?? j.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </s-section>
    </s-page>
  );
}
