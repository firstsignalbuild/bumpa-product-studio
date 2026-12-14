import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { fetchReadiness, type ReadinessResponse } from "./readiness";

export default async () => {
  render(<VariantBlock />, document.body);
};

function VariantBlock() {
  const variantId = shopify.data.selected[0]?.id as string;
  const [r, setR] = useState<ReadinessResponse | { error: string; message?: string } | null>(null);
  useEffect(() => {
    // The variant target gives the variant; ask Admin for its product, then Studio for readiness.
    shopify
      .query<{ productVariant: { product: { id: string } } | null }>(`query V($id: ID!) { productVariant(id: $id) { product { id } } }`, { variables: { id: variantId } })
      .then(({ data }) => (data?.productVariant ? fetchReadiness(data.productVariant.product.id, variantId) : { error: "not_found" }))
      .then(setR)
      .catch(() => setR({ error: "network" }));
  }, [variantId]);

  if (!r) return <s-admin-block heading="Product Studio"><s-spinner /></s-admin-block>;
  if ("error" in r) return <s-admin-block heading="Product Studio"><s-text color="subdued">{r.message ?? "Readiness is unavailable right now."}</s-text></s-admin-block>;
  return (
    <s-admin-block heading="Product Studio">
      <s-stack gap="small-300">
        {r.variantIssues.length ? (
          <s-unordered-list>{r.variantIssues.map((i) => <s-list-item key={i}>{i}</s-list-item>)}</s-unordered-list>
        ) : (
          <s-text>No issues for this variant.</s-text>
        )}
        <s-link href={`app:${r.appPath}`}>Edit in the variant grid</s-link>
      </s-stack>
    </s-admin-block>
  );
}
