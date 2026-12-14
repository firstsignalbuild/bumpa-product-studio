import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, Link, redirect, useLoaderData, useLocation, useNavigation, useSearchParams } from "react-router";
import { getStudioContext, requireCap } from "../lib/server/context.server";
import { queryCatalog, rebuildIndex, type CatalogFilters, type SavedView } from "../lib/server/catalog.server";
import { createDryRun, type BulkKind, type BulkParams } from "../lib/server/bulk.server";
import { FIELD_BY_ID } from "../lib/domain/fields";
import prisma from "../db.server";

const VIEWS: { id: SavedView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "missing_photos", label: "Missing photos" },
  { id: "missing_content", label: "Missing content" },
  { id: "variant_issues", label: "Variant issues" },
  { id: "wholesale_incomplete", label: "Wholesale incomplete" },
  { id: "ready_for_review", label: "Ready for review" },
  { id: "recently_updated", label: "Recently updated" },
];

function filtersFrom(url: URL): CatalogFilters {
  const g = (k: string) => url.searchParams.get(k) || undefined;
  return {
    q: g("q"),
    brand: g("brand"),
    status: g("status"),
    collection: g("collection"),
    channel: g("channel") as CatalogFilters["channel"],
    readiness: g("readiness") as CatalogFilters["readiness"],
    updatedSince: g("since"),
    view: (g("view") as SavedView) ?? "all",
  };
}

let indexing: Promise<unknown> | null = null;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  requireCap(ctx, "catalog.read");
  const url = new URL(request.url);
  const state = await prisma.indexState.findUnique({ where: { shop: ctx.shop } });
  if (!state || state.status === "idle") {
    // Bootstrap the derived index. Demo finishes quickly; live shows an indexing state until complete.
    indexing ??= rebuildIndex(ctx.gateway).finally(() => (indexing = null));
    if (ctx.mode === "demo") await indexing;
  }
  const filters = filtersFrom(url);
  const result = await queryCatalog(ctx.shop, filters, url.searchParams.get("cursor"));
  const ref = await ctx.gateway.referenceData();
  const brands = Object.values(ref.brands).map((b) => ({ id: b.id, name: b.name }));
  const collections = new Map<string, string>();
  for (const r of await prisma.catalogIndex.findMany({ where: { shop: ctx.shop }, select: { collections: true } })) {
    for (const c of (r.collections as { id: string; title: string }[]) ?? []) collections.set(c.id, c.title);
  }
  return {
    ...result,
    rows: result.rows.map((r) => ({ ...r, shopifyUpdatedAt: r.shopifyUpdatedAt.toISOString(), indexedAt: r.indexedAt.toISOString() })),
    filters,
    brands,
    collections: [...collections].map(([id, title]) => ({ id, title })),
    canBulk: ctx.caps.has("bulk.run"),
    canPrice: ctx.caps.has("pricing.edit"),
    canWholesale: ctx.caps.has("wholesale.edit"),
    canCreate: ctx.caps.has("draft.create"),
    badges: FIELD_BY_ID.badge.choices ?? [],
    series: FIELD_BY_ID.category.choices ?? [],
    mode: ctx.mode,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "refresh") {
    requireCap(ctx, "catalog.read");
    indexing ??= rebuildIndex(ctx.gateway).finally(() => (indexing = null));
    if (ctx.mode === "demo") await indexing;
    return redirect(new URL(request.url).pathname + new URL(request.url).search);
  }
  if (intent === "bulk") {
    const kind = String(form.get("kind")) as BulkKind;
    const params: BulkParams = {};
    if (kind === "badge") params.badge = String(form.get("badge") || "") || null;
    if (kind === "series") params.series = String(form.get("series"));
    if (kind === "wholesale_eligible") params.wholesaleEligible = form.get("wholesaleEligible") === "true";
    if (kind === "price") {
      const mode = String(form.get("priceMode"));
      params.price = mode === "percent" ? { mode: "percent", value: Number(form.get("priceValue")) } : { mode: "set", value: String(form.get("priceValue")) };
    }
    const scope = String(form.get("scope"));
    const target =
      scope === "all"
        ? { filters: JSON.parse(String(form.get("filters"))) as CatalogFilters }
        : { productIds: form.getAll("productId").map(String) };
    const job = await createDryRun(ctx, kind, params, target);
    return redirect(`/app/jobs/${job.id}`);
  }
  throw new Response("Unknown action", { status: 400 });
};

function scorePill(score: number | null, blockers: number) {
  if (score === null) return <span className="studio-pill">Unassessed</span>;
  const tone = blockers > 0 ? "critical" : score >= 90 ? "success" : "warning";
  return (
    <span className="studio-pill" data-tone={tone}>
      {Math.round(score)}%{blockers ? ` · ${blockers} blocker${blockers > 1 ? "s" : ""}` : ""}
    </span>
  );
}

export default function Catalog() {
  const data = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const location = useLocation();
  const nav = useNavigation();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scope, setScope] = useState<"page" | "all">("page");
  const [kind, setKind] = useState<BulkKind>("badge");

  // Restore scroll position when returning to the same filtered view.
  useEffect(() => {
    const key = `studio-scroll:${location.search}`;
    const y = Number(sessionStorage.getItem(key) ?? 0);
    if (y) window.scrollTo(0, y);
    const save = () => sessionStorage.setItem(key, String(window.scrollY));
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [location.search]);
  useEffect(() => setSelected(new Set()), [location.search]);

  const viewHref = (v: SavedView) => {
    const p = new URLSearchParams(params);
    p.set("view", v);
    p.delete("cursor");
    return `?${p.toString()}`;
  };
  const pageIds = useMemo(() => data.rows.map((r) => r.productId), [data.rows]);
  const indexState = data.index;
  const selCount = scope === "all" ? data.total : selected.size;

  return (
    <s-page heading="Catalog">
      {data.canCreate && (
        <s-button slot="primary-action" href="/app/products/new">
          Create product
        </s-button>
      )}
      <s-section>
        <s-stack direction="inline" gap="base" alignItems="center">
          <s-text>
            {indexState?.status === "complete"
              ? `Indexed ${indexState.total} products · last sync ${indexState.lastSyncAt ? new Date(indexState.lastSyncAt).toLocaleString() : "never"}`
              : indexState?.status === "failed"
                ? `Indexing failed: ${indexState.message ?? "unknown error"}`
                : `Indexing… ${indexState?.done ?? 0} products so far. Counts are incomplete until indexing finishes.`}
          </s-text>
          <Form method="post">
            <input type="hidden" name="intent" value="refresh" />
            <s-button type="submit" variant="tertiary" loading={nav.formData?.get("intent") === "refresh" || undefined}>
              Refresh from Shopify
            </s-button>
          </Form>
        </s-stack>

        <Form method="get" role="search" aria-label="Filter catalog">
          <input type="hidden" name="view" value={data.filters.view ?? "all"} />
          <s-stack direction="inline" gap="base" alignItems="end">
            <s-search-field label="Search" labelAccessibilityVisibility="exclusive" name="q" placeholder="Title, handle, SKU or barcode" defaultValue={data.filters.q ?? ""} />
            <s-select label="Brand" name="brand" value={data.filters.brand ?? ""}>
              <s-option value="">All brands</s-option>
              {data.brands.map((b) => (
                <s-option key={b.id} value={b.id}>
                  {b.name}
                </s-option>
              ))}
            </s-select>
            <s-select label="Shopify status" name="status" value={data.filters.status ?? ""}>
              <s-option value="">Any</s-option>
              <s-option value="ACTIVE">Active</s-option>
              <s-option value="DRAFT">Draft</s-option>
              <s-option value="ARCHIVED">Archived</s-option>
            </s-select>
            <s-select label="Collection" name="collection" value={data.filters.collection ?? ""}>
              <s-option value="">Any</s-option>
              {data.collections.map((c) => (
                <s-option key={c.id} value={c.id}>
                  {c.title}
                </s-option>
              ))}
            </s-select>
            <s-select label="Channel" name="channel" value={data.filters.channel ?? ""}>
              <s-option value="">Any</s-option>
              <s-option value="dtc">DTC</s-option>
              <s-option value="wholesale">Wholesale enabled</s-option>
            </s-select>
            <s-select label="Readiness" name="readiness" value={data.filters.readiness ?? ""}>
              <s-option value="">Any</s-option>
              <s-option value="eligible">Eligible for review</s-option>
              <s-option value="blocked">Has blockers</s-option>
              <s-option value="incomplete">Incomplete</s-option>
            </s-select>
            <s-date-field label="Updated since" name="since" value={data.filters.updatedSince ?? ""} />
            <s-button type="submit">Apply</s-button>
          </s-stack>
        </Form>

        <div className="studio-views" role="list" aria-label="Saved views">
          {VIEWS.map((v) => (
            <Link key={v.id} to={viewHref(v.id)} role="listitem" aria-current={data.filters.view === v.id ? "page" : undefined}>
              <span className="studio-pill" data-tone={data.filters.view === v.id ? "info" : undefined}>
                {v.label} ({data.viewCounts[v.id]})
              </span>
            </Link>
          ))}
        </div>
      </s-section>

      <s-section padding="none">
        {data.rows.length === 0 ? (
          <s-box padding="large">
            <s-paragraph>No products match these filters.</s-paragraph>
          </s-box>
        ) : (
          <Form method="post">
            <input type="hidden" name="intent" value="bulk" />
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="filters" value={JSON.stringify(data.filters)} />
            {scope === "page" && [...selected].map((id) => <input key={id} type="hidden" name="productId" value={id} />)}
            {data.canBulk && (
              <s-box padding="base">
                <s-stack direction="inline" gap="base" alignItems="center">
                  <s-text>
                    {scope === "all" ? `All ${data.total} matching products selected (target list is frozen at dry run)` : `${selected.size} selected on this page`}
                  </s-text>
                  {scope === "page" && data.total > data.rows.length && (
                    <s-button variant="tertiary" onClick={() => setScope("all")}>
                      Select all {data.total} matching
                    </s-button>
                  )}
                  {scope === "all" && (
                    <s-button variant="tertiary" onClick={() => setScope("page")}>
                      Back to page selection
                    </s-button>
                  )}
                  <label>
                    Bulk action{" "}
                    <select name="kind" value={kind} onChange={(e) => setKind(e.currentTarget.value as BulkKind)}>
                      <option value="badge">Assign badge</option>
                      <option value="series">Fill empty series (Bippits)</option>
                      {data.canWholesale && <option value="wholesale_eligible">Wholesale eligibility</option>}
                      {data.canPrice && <option value="price">Change base price (USD)</option>}
                    </select>
                  </label>
                  {kind === "badge" && (
                    <select name="badge" aria-label="Badge">
                      <option value="">Remove badge</option>
                      {data.badges.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  )}
                  {kind === "series" && (
                    <select name="series" aria-label="Series">
                      {data.series.map((b) => (
                        <option key={b}>{b}</option>
                      ))}
                    </select>
                  )}
                  {kind === "wholesale_eligible" && (
                    <select name="wholesaleEligible" aria-label="Wholesale eligible">
                      <option value="true">Eligible</option>
                      <option value="false">Not eligible</option>
                    </select>
                  )}
                  {kind === "price" && (
                    <>
                      <select name="priceMode" aria-label="Price change type">
                        <option value="percent">Adjust by %</option>
                        <option value="set">Set to USD</option>
                      </select>
                      <input name="priceValue" aria-label="Value" size={8} required />
                    </>
                  )}
                  <s-button type="submit" disabled={selCount === 0 || undefined}>
                    Dry run for {selCount}
                  </s-button>
                </s-stack>
              </s-box>
            )}
            <table className="studio-grid" aria-label="Products">
              <thead>
                <tr>
                  <th scope="col">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={pageIds.length > 0 && pageIds.every((id) => selected.has(id))}
                      onChange={(e) => setSelected(e.currentTarget.checked ? new Set(pageIds) : new Set())}
                      disabled={scope === "all"}
                    />
                  </th>
                  <th scope="col">Product</th>
                  <th scope="col">Brand</th>
                  <th scope="col">Variants</th>
                  <th scope="col">Media</th>
                  <th scope="col">First issue</th>
                  <th scope="col">Shopify status</th>
                  <th scope="col">DTC readiness</th>
                  <th scope="col">Wholesale</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.productId} className="studio-catalog-row" aria-selected={scope === "all" || selected.has(r.productId)}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.title}`}
                        disabled={scope === "all"}
                        checked={scope === "all" || selected.has(r.productId)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.currentTarget.checked) next.add(r.productId);
                          else next.delete(r.productId);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td>
                      <s-stack direction="inline" gap="small-200" alignItems="center">
                        {r.thumbnailUrl ? <img className="studio-thumb" src={r.thumbnailUrl} alt="" /> : <span className="studio-thumb" aria-hidden="true">{r.title.slice(0, 1)}</span>}
                        <Link to={`/app/products/${encodeURIComponent(r.productId)}${location.search ? `?from=${encodeURIComponent(location.search)}` : ""}`}>{r.title}</Link>
                        {r.stale && <span className="studio-pill" data-tone="warning">Syncing</span>}
                      </s-stack>
                    </td>
                    <td>{r.brandName ?? <span className="studio-muted">—</span>}</td>
                    <td>{r.variantCount}</td>
                    <td>
                      {r.mediaComplete}/{r.mediaRequired}
                    </td>
                    <td>
                      {r.firstIssue ? (
                        <Link to={`/app/products/${encodeURIComponent(r.productId)}?issues=1`}>
                          {r.firstIssue}
                          {r.issueCount > 1 ? ` (+${r.issueCount - 1})` : ""}
                        </Link>
                      ) : (
                        <span className="studio-muted">None</span>
                      )}
                    </td>
                    <td>
                      <span className="studio-pill">{r.status.charAt(0) + r.status.slice(1).toLowerCase()}</span>
                    </td>
                    <td>{scorePill(r.dtcScore, r.dtcBlockers)}</td>
                    <td>{r.wholesaleEnabled ? scorePill(r.wholesaleScore, r.wholesaleBlockers) : <span className="studio-muted">Not enabled</span>}</td>
                    <td>{new Date(r.shopifyUpdatedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Form>
        )}
        <s-box padding="base">
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-text>
              Showing {data.rows.length} of {data.total} matching
            </s-text>
            {params.get("cursor") && (
              <Link to={`?${(() => { const p = new URLSearchParams(params); p.delete("cursor"); return p.toString(); })()}`}>First page</Link>
            )}
            {data.nextCursor && (
              <Link to={`?${(() => { const p = new URLSearchParams(params); p.set("cursor", data.nextCursor!); return p.toString(); })()}`}>Next page</Link>
            )}
          </s-stack>
        </s-box>
      </s-section>
    </s-page>
  );
}
