import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Link, Outlet, useLoaderData, useRouteError, isRouteErrorResponse } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { getStudioContext } from "../lib/server/context.server";
import { ROLES } from "../lib/domain/roles";
import studioCss from "../styles/studio.css?url";

export const links = () => [{ rel: "stylesheet", href: studioCss }];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  return {
    apiKey: process.env.SHOPIFY_API_KEY || "",
    mode: ctx.mode,
    shop: ctx.shop,
    userName: ctx.userName,
    roles: ctx.roles,
    readOnly: ctx.readOnly,
  };
};

function Nav() {
  return (
    <>
      <s-app-nav>
        <s-link href="/app">Catalog</s-link>
        <s-link href="/app/review">Review queue</s-link>
        <s-link href="/app/jobs">Bulk jobs</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>
    </>
  );
}

function DemoChrome({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  return (
    <>
      <script src="https://cdn.shopify.com/shopifycloud/polaris.js" />
      <div className="studio-demo-banner" role="status">
        <strong>Demo mode.</strong> Fixtures from the dev store (captured 2026-12-14). Live Shopify writes are disabled; every save is
        simulated in memory and labeled “Simulated”. Proposed new metafield definitions are treated as approved.
        <form method="post" action="/app/demo-role" className="studio-demo-roles">
          <span>Acting as:</span>
          {ROLES.map((r) => (
            <label key={r}>
              <input type="checkbox" name="roles" value={r} defaultChecked={roles.includes(r)} /> {r.replace("_", " ")}
            </label>
          ))}
          <button type="submit">Switch roles</button>
        </form>
      </div>
      <nav className="studio-demo-nav" aria-label="Product Studio">
        <Link to="/app">Catalog</Link>
        <Link to="/app/review">Review queue</Link>
        <Link to="/app/jobs">Bulk jobs</Link>
        <Link to="/app/settings">Settings</Link>
      </nav>
      {children}
    </>
  );
}

export default function App() {
  const { apiKey, mode, roles, readOnly } = useLoaderData<typeof loader>();
  const body = (
    <>
      {readOnly.on && (
        <div className="studio-readonly" role="alert">
          Product Studio is read-only: {readOnly.reason ?? "writes are paused"}.
        </div>
      )}
      <Outlet />
    </>
  );
  if (mode === "demo") return <DemoChrome roles={roles}>{body}</DemoChrome>;
  return (
    <AppProvider apiKey={apiKey}>
      <Nav />
      {body}
    </AppProvider>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 403) {
    let message = "You don't have permission to view this.";
    try {
      message = JSON.parse(error.data).message ?? message;
    } catch {
      /* plain text */
    }
    return (
      <div className="studio-page">
        <h1>Permission denied</h1>
        <p>{message}</p>
        <p>
          <a href="/app">Back to the catalog</a>
        </p>
      </div>
    );
  }
  return boundary.error(error);
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
