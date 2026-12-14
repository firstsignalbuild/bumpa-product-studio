import type { LoaderFunctionArgs } from "react-router";
import { redirect, Form, useLoaderData } from "react-router";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (process.env.DEMO_MODE === "1") throw redirect("/app");
  if (url.searchParams.get("shop")) throw redirect(`/app?${url.searchParams.toString()}`);
  const { login } = await import("../../shopify.server");
  return { showForm: Boolean(login) };
};

export default function Index() {
  const { showForm } = useLoaderData<typeof loader>();
  return (
    <main style={{ fontFamily: "Inter, system-ui, sans-serif", maxWidth: 480, margin: "10vh auto", padding: 24 }}>
      <h1>Bumpa Product Studio</h1>
      <p>Open this app from Shopify Admin → Apps → Bumpa Product Studio.</p>
      {showForm && (
        <Form method="post" action="/auth/login">
          <label>
            Shop domain <input type="text" name="shop" placeholder="bumpa-redirect-dev.myshopify.com" />
          </label>{" "}
          <button type="submit">Log in</button>
        </Form>
      )}
    </main>
  );
}
