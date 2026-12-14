import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CHANNEL_LABEL, fetchReadiness, type ReadinessResponse } from "./readiness";

export default async () => {
  render(<Action />, document.body);
};

function Action() {
  const productId = shopify.data.selected[0]?.id as string;
  const [r, setR] = useState<ReadinessResponse | { error: string; message?: string } | null>(null);
  useEffect(() => {
    fetchReadiness(productId).then(setR).catch(() => setR({ error: "network" }));
  }, [productId]);
  const path = r && !("error" in r) ? r.appPath : `/app/products/${encodeURIComponent(productId)}`;

  return (
    <s-admin-action heading="Open in Product Studio">
      {!r ? (
        <s-spinner />
      ) : "error" in r ? (
        <s-text>{r.message ?? "Readiness is unavailable right now."}</s-text>
      ) : (
        <s-stack gap="small-300">
          {r.channels.map((c) => (
            <s-text key={c.channel}>{`${CHANNEL_LABEL[c.channel]}: ${c.score}% · ${c.review}`}</s-text>
          ))}
        </s-stack>
      )}
      <s-button slot="primary-action" href={`app:${path}`}>Open editor</s-button>
      <s-button slot="secondary-actions" onClick={() => shopify.close()}>Close</s-button>
    </s-admin-action>
  );
}
