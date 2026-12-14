import type { LoaderFunctionArgs } from "react-router";
import { Form, Link, useLoaderData } from "react-router";
import { getStudioContext } from "../lib/server/context.server";
import { reviewQueue } from "../lib/server/review.server";
import { REVIEW_LABELS } from "../lib/domain/reviewLabels";
import type { Channel, ReviewState } from "../lib/domain/types";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const url = new URL(request.url);
  const f = {
    channel: (url.searchParams.get("channel") || undefined) as Channel | undefined,
    brand: url.searchParams.get("brand") || undefined,
    state: url.searchParams.get("state") || undefined,
  };
  const items = await reviewQueue(ctx, f);
  const ref = await ctx.gateway.referenceData();
  return {
    f,
    brands: Object.values(ref.brands).map((b) => ({ id: b.id, name: b.name })),
    items: items.map((i) => ({
      id: i.id,
      productId: i.productId,
      channel: i.channel,
      state: i.state as ReviewState,
      revision: i.revision,
      submittedBy: i.submittedBy,
      submittedAt: i.submittedAt?.toISOString() ?? null,
      changedFields: i.changedFields,
      reason: i.reason,
      title: i.product?.title ?? i.productId,
      blockers: i.channel === "wholesale" ? (i.product?.wholesaleBlockers ?? 0) : (i.product?.dtcBlockers ?? 0),
      score: i.channel === "wholesale" ? (i.product?.wholesaleScore ?? null) : (i.product?.dtcScore ?? null),
      comments: i.events.filter((e) => e.comment).map((e) => ({ actor: e.actor, comment: e.comment })),
    })),
  };
};

export default function ReviewQueue() {
  const { f, brands, items } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Review queue">
      <s-section>
        <Form method="get">
          <s-stack direction="inline" gap="base" alignItems="end">
            <s-select label="Channel" name="channel" value={f.channel ?? ""}>
              <s-option value="">All</s-option>
              <s-option value="dtc">DTC</s-option>
              <s-option value="wholesale">Wholesale</s-option>
            </s-select>
            <s-select label="Brand" name="brand" value={f.brand ?? ""}>
              <s-option value="">All</s-option>
              {brands.map((b) => (
                <s-option key={b.id} value={b.id}>
                  {b.name}
                </s-option>
              ))}
            </s-select>
            <s-select label="Status" name="state" value={f.state ?? ""}>
              <s-option value="">Open and recent</s-option>
              {Object.entries(REVIEW_LABELS).map(([k, v]) => (
                <s-option key={k} value={k}>
                  {v}
                </s-option>
              ))}
            </s-select>
            <s-button type="submit">Apply</s-button>
          </s-stack>
        </Form>
      </s-section>
      <s-section padding="none">
        {items.length === 0 ? (
          <s-box padding="large">
            <s-paragraph>Nothing in the queue for these filters.</s-paragraph>
          </s-box>
        ) : (
          <table className="studio-grid" aria-label="Review items">
            <thead>
              <tr>
                <th>Product</th>
                <th>Channel</th>
                <th>Status</th>
                <th>Revision</th>
                <th>Submitted by</th>
                <th>Changed</th>
                <th>Readiness</th>
                <th>Reviewer comments</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={`/app/products/${encodeURIComponent(i.productId)}`}>{i.title}</Link>
                  </td>
                  <td>{i.channel === "dtc" ? "DTC" : "Wholesale"}</td>
                  <td>
                    <span className="studio-pill" data-tone={i.state === "approved" ? "success" : i.state === "changes_requested" ? "critical" : "info"}>
                      {REVIEW_LABELS[i.state]}
                    </span>
                  </td>
                  <td>{i.revision}</td>
                  <td>
                    {i.submittedBy ?? "—"}
                    {i.submittedAt ? ` · ${new Date(i.submittedAt).toLocaleString()}` : ""}
                  </td>
                  <td>{i.changedFields.join(", ") || "—"}</td>
                  <td>
                    {i.score === null ? "Unassessed" : `${Math.round(i.score)}%`}
                    {i.blockers ? ` · ${i.blockers} blocker(s)` : ""}
                  </td>
                  <td>{i.comments.map((c, k) => <div key={k}>{c.comment}</div>)}{i.reason && !i.comments.length ? i.reason : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </s-section>
    </s-page>
  );
}
