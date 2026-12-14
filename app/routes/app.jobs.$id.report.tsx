import type { LoaderFunctionArgs } from "react-router";
import { getStudioContext, requireCap } from "../lib/server/context.server";
import { failureReportCsv } from "../lib/server/bulk.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "bulk.run");
  const csv = await failureReportCsv(ctx.shop, params.id!);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bulk-${params.id}-failures.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
};
