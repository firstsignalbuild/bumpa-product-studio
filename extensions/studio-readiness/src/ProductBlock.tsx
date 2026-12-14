import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CHANNEL_LABEL, fetchReadiness, type ReadinessResponse } from "./readiness";

export default async () => {
  render(<Block />, document.body);
};

function Block() {
  const productId = shopify.data.selected[0]?.id as string;
  const [r, setR] = useState<ReadinessResponse | { error: string; message?: string } | null>(null);
  useEffect(() => {
    fetchReadiness(productId).then(setR).catch(() => setR({ error: "network" }));
  }, [productId]);

  if (!r) return <s-admin-block heading="Product Studio"><s-spinner /></s-admin-block>;
  if ("error" in r) {
    return (
      <s-admin-block heading="Product Studio">
        <s-text color="subdued">{r.message ?? "Readiness is unavailable right now. Open Product Studio for details."}</s-text>
      </s-admin-block>
    );
  }
  return (
    <s-admin-block heading="Product Studio">
      <s-stack gap="base">
        {r.channels.map((c) => (
          <s-stack key={c.channel} direction="inline" gap="small-300" alignItems="center">
            <s-text type="strong">{CHANNEL_LABEL[c.channel]}</s-text>
            <s-badge tone={c.eligible ? "success" : c.blockers ? "critical" : "warning"}>{`${c.score}%`}</s-badge>
            <s-text color="subdued">{c.blockers ? `${c.blockers} blocker${c.blockers > 1 ? "s" : ""}` : "No blockers"}</s-text>
            <s-text color="subdued">{c.review}</s-text>
          </s-stack>
        ))}
        {r.topIssues.length > 0 && (
          <s-unordered-list>
            {r.topIssues.map((i) => (
              <s-list-item key={i.label}>{i.blocker ? `Blocker: ${i.label}` : i.label}</s-list-item>
            ))}
          </s-unordered-list>
        )}
        <s-link href={`app:${r.appPath}`}>Edit in Product Studio</s-link>
      </s-stack>
    </s-admin-block>
  );
}
