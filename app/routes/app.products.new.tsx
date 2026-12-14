import { randomUUID } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, Link, redirect, useActionData, useLoaderData, useNavigation } from "react-router";
import { getStudioContext, requireCap } from "../lib/server/context.server";
import { createDraft } from "../lib/server/products.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "draft.create");
  const ref = await ctx.gateway.referenceData();
  const url = new URL(request.url);
  const title = url.searchParams.get("title") ?? "";
  const matches = title.trim() ? await ctx.gateway.findDuplicateCandidates(title) : [];
  return {
    families: Object.values(ref.families).map((f) => ({ id: f.id, name: f.name })).sort((a, b) => a.name.localeCompare(b.name)),
    // A fresh idempotency key per form render: resubmitting the same form cannot create a second product.
    key: randomUUID(),
    title,
    familyId: url.searchParams.get("family") ?? "",
    matches,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const form = await request.formData();
  const res = await createDraft(ctx, String(form.get("title") ?? ""), String(form.get("familyId") ?? ""), String(form.get("key")));
  if (res.kind === "created") return redirect(`/app/products/${encodeURIComponent(res.productId)}?created=1`);
  return { errors: res.errors, title: String(form.get("title") ?? ""), familyId: String(form.get("familyId") ?? "") };
};

export default function NewProduct() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const nav = useNavigation();
  const err = (f: string) => result?.errors.find((e) => e.field === f)?.message;
  return (
    <s-page heading="Create product">
      <s-section>
        <s-paragraph>
          Studio creates a Shopify draft with a title and product family. It is not published to any channel. Add options and variants in Shopify, then return here to edit.
        </s-paragraph>
        <Form method="get">
          <s-stack direction="inline" gap="base" alignItems="end">
            <s-text-field label="Title" name="title" defaultValue={result?.title ?? data.title} />
            <s-select label="Product family" name="family" value={result?.familyId ?? data.familyId}>
              <s-option value="">Choose a family</s-option>
              {data.families.map((f) => (
                <s-option key={f.id} value={f.id}>
                  {f.name}
                </s-option>
              ))}
            </s-select>
            <s-button type="submit" variant="secondary">
              Check for duplicates
            </s-button>
          </s-stack>
        </Form>
        {data.title && (
          <s-box padding="base">
            {data.matches.length ? (
              <s-banner tone="warning" heading={`${data.matches.length} possible duplicate(s)`}>
                {data.matches.map((m) => (
                  <div key={m.id}>
                    <Link to={`/app/products/${encodeURIComponent(m.id)}`} target="_blank">
                      {m.title}
                    </Link>{" "}
                    ({m.status.toLowerCase()}, /{m.handle})
                  </div>
                ))}
              </s-banner>
            ) : (
              <s-text>No similar titles found.</s-text>
            )}
          </s-box>
        )}
        {data.title && (
          <Form method="post">
            <input type="hidden" name="key" value={data.key} />
            <input type="hidden" name="title" value={data.title} />
            <input type="hidden" name="familyId" value={data.familyId} />
            {err("title") && <s-banner tone="critical">{err("title")}</s-banner>}
            {err("product_family") && <s-banner tone="critical">{err("product_family")}</s-banner>}
            <s-button type="submit" variant="primary" disabled={nav.state !== "idle" || !data.familyId || undefined}>
              Create draft “{data.title}”
            </s-button>
          </Form>
        )}
      </s-section>
    </s-page>
  );
}
