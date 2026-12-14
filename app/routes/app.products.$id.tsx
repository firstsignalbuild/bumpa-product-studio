import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Link, useBlocker, useFetcher, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import prisma from "../db.server";
import { FieldInput } from "../components/FieldInput";
import { VariantGrid } from "../components/VariantGrid";
import { PreviewPanel } from "../components/PreviewPanel";
import { FIELD_BY_ID, fieldsForTab, type EditorTab, type FieldDef } from "../lib/domain/fields";
import { CATEGORY_LABELS, type Readiness } from "../lib/domain/readiness";
import { REVIEW_LABELS } from "../lib/domain/reviewLabels";
import { TEMPLATES, resolveField, templateSwitchDiff } from "../lib/domain/templates";
import type { Channel, ProductRecord, ReviewState, TemplateId } from "../lib/domain/types";
import { collectChanges, liveImpact, type Conflict, type DirtyChange } from "../lib/domain/writePlan";
import { findDuplicateSkus, validateVariantEdits, type VariantEdits } from "../lib/domain/variants";
import { seoGuidance, type FieldError } from "../lib/domain/validation";
import { getStudioContext, requireCap, requireWritable, type StudioContext } from "../lib/server/context.server";
import { loadEditor, saveProduct, retryOperation, restoreOperation, recordSafetyVerification, clearSafetyVerification, savePlacements } from "../lib/server/products.server";
import { submitForReview, decideReview } from "../lib/server/review.server";
import { createPreviewCode } from "../lib/server/preview.server";
import { injectFailure, simulateNativeEdit } from "../lib/server/demoGateway.server";
import { MEDIA_UPDATE_ALT } from "../lib/shopify/operations";
import { audit } from "../lib/server/audit.server";
import { ReviewError } from "../lib/domain/review";

const TABS: { id: EditorTab | "preview"; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "merchandising", label: "Merchandising" },
  { id: "media", label: "Media" },
  { id: "variants", label: "Variants" },
  { id: "details", label: "Details" },
  { id: "safety", label: "Safety & care" },
  { id: "cross_selling", label: "Cross-selling" },
  { id: "wholesale", label: "Wholesale" },
  { id: "seo", label: "SEO" },
  { id: "preview", label: "Preview" },
];

const PLACEMENT_ROLES = ["hero", "alternate", "in_use", "lifestyle", "scale", "detail", "included", "group", "demo", "packaging", "retail_display"];

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const id = decodeURIComponent(params.id!);
  const data = await loadEditor(ctx, id);
  if (!data) throw new Response("Product not found", { status: 404 });
  const ops = await prisma.writeOperation.findMany({ where: { shop: ctx.shop, productId: id, kind: { in: ["save", "restore"] } }, orderBy: { createdAt: "desc" }, take: 5 });
  return {
    mode: ctx.mode,
    caps: [...ctx.caps],
    product: data.product,
    template: data.template,
    dtc: data.dtc,
    wholesale: data.wholesale,
    reviews: data.reviews.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString(), submittedAt: r.submittedAt?.toISOString() ?? null, decidedAt: r.decidedAt?.toISOString() ?? null, events: r.events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })) })),
    safety: data.safety ? { ...data.safety, verifiedAt: data.safety.verifiedAt.toISOString(), updatedAt: data.safety.updatedAt.toISOString() } : null,
    placements: data.placements.map((p) => ({ role: p.role, mediaId: p.mediaId })),
    warnings: data.warnings.map((w) => ({ code: w.code, text: w.text })),
    provisioned: data.provisioned,
    families: Object.values(data.cctx.families).map((f) => ({ id: f.id, name: f.name, brandId: f.brandId, divisionId: f.divisionId, defaults: f.defaults })),
    brands: Object.values(data.cctx.brands).map((b) => ({ id: b.id, name: b.name, parent: b.parentBrandId })),
    divisions: Object.values(data.cctx.divisions).map((d) => ({ id: d.id, name: d.name })),
    skuIndex: [...data.cctx.skuIndex.entries()],
    skuIndexComplete: data.cctx.skuIndexComplete,
    ops: ops.map((o) => ({ id: o.id, kind: o.kind, status: o.status, createdAt: o.createdAt.toISOString(), results: o.results as { stepId: string; status: string; message?: string }[] })),
    checkedAt: new Date().toISOString(),
    storefrontPreview: !!process.env.STOREFRONT_PREVIEW_URL,
  };
};

async function updateAlt(ctx: StudioContext, productId: string, mediaId: string, alt: string) {
  requireWritable(ctx);
  requireCap(ctx, "content.edit");
  const r = await ctx.gateway.client.request(MEDIA_UPDATE_ALT, { files: [{ id: mediaId, alt }] });
  const errs = (r.data?.fileUpdate as { userErrors?: { message: string }[] } | undefined)?.userErrors ?? [];
  const ok = !r.errors?.length && !errs.length;
  await audit(ctx, { resource: productId, action: "media.alt", changedKeys: ["alt"], result: ok ? "saved" : "failed", detail: { mediaId } });
  return ok ? { ok: true } : { ok: false, error: [...(r.errors ?? []), ...errs].map((e) => e.message).join("; ") };
}

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const id = decodeURIComponent(params.id!);
  const body = await request.json();
  try {
    switch (body.intent) {
      case "save":
        return { intent: "save", res: await saveProduct(ctx, id, body) };
      case "retry":
        return { intent: "save", res: await retryOperation(ctx, body.operationId) };
      case "restore":
        return { intent: "restore", res: await restoreOperation(ctx, body.operationId, !!body.confirmLive) };
      case "submit":
        return { intent: "review", res: await submitForReview(ctx, id, body.channel) };
      case "decide":
        return { intent: "review", res: await decideReview(ctx, id, body.channel, body.decision, body.reason ?? null) };
      case "safety_verify":
        await recordSafetyVerification(ctx, id, body);
        return { intent: "safety", ok: true };
      case "safety_clear":
        await clearSafetyVerification(ctx, id);
        return { intent: "safety", ok: true };
      case "placements":
        await savePlacements(ctx, id, body.placements);
        return { intent: "placements", ok: true };
      case "alt":
        return { intent: "alt", res: await updateAlt(ctx, id, body.mediaId, body.alt) };
      case "preview":
        return { intent: "preview", res: await createPreviewCode(ctx, { productId: id, variantId: body.variantId ?? null, channel: body.channel ?? "dtc", draft: body.draft ?? null }) };
      case "demo_fail":
        if (ctx.mode !== "demo") throw new Response("Not available", { status: 404 });
        injectFailure({ match: new RegExp(body.op), kind: body.kind, times: body.times ?? 1 });
        return { intent: "demo", ok: true };
      case "demo_native_edit":
        if (ctx.mode !== "demo") throw new Response("Not available", { status: 404 });
        simulateNativeEdit(id, (p) => {
          p.metafields.tagline = `Edited in Shopify at ${new Date().toLocaleTimeString()}`;
        });
        return { intent: "demo", ok: true };
      default:
        throw new Response("Unknown intent", { status: 400 });
    }
  } catch (e) {
    if (e instanceof ReviewError) return { intent: "error", error: e.message };
    if (e instanceof Response) {
      const text = await e.text();
      let msg = text;
      try {
        msg = JSON.parse(text).message ?? text;
      } catch {
        /* text */
      }
      return { intent: "error", error: msg, status: e.status };
    }
    throw e;
  }
};

type LoaderData = ReturnType<typeof useLoaderData<typeof loader>>;
type SaveRes = Awaited<ReturnType<typeof saveProduct>>;

function fieldValue(p: ProductRecord, f: FieldDef): string | null {
  if (f.source.kind === "metafield") return p.metafields[f.source.key] ?? null;
  if (f.id === "seoTitle") return p.seoTitle;
  if (f.id === "seoDescription") return p.seoDescription;
  if (f.id === "tags") return JSON.stringify(p.tags);
  return ((p as unknown as Record<string, unknown>)[f.id] as string) ?? null;
}

function ReadinessCard({ r, label, onGo }: { r: Readiness; label: string; onGo: (tab: string, owner?: string) => void }) {
  const issues = [...r.blockers.map((b) => ({ label: b.message, tab: b.tab, ownerId: b.ownerId, blocker: true })), ...r.checks.filter((c) => c.result !== "pass").map((c) => ({ label: c.result === "pending" ? `${c.label} (pending)` : c.label, tab: c.tab, ownerId: c.ownerId, blocker: false }))];
  return (
    <section className="studio-card" aria-label={`${label} readiness`}>
      <h2>
        {label} readiness: {r.display}{" "}
        <span className="studio-pill" data-tone={r.eligible ? "success" : r.blockers.length ? "critical" : "warning"}>
          {r.eligible ? "Eligible" : r.blockers.length ? `${r.blockers.length} blocker(s)` : "Below 90%"}
        </span>
      </h2>
      <ul style={{ margin: 0, paddingLeft: 16 }}>
        {r.categories.map((c) => (
          <li key={c.id}>
            {CATEGORY_LABELS[c.id]}: {c.applicable ? `${c.passed}/${c.total}${c.pending ? ` (${c.pending} pending)` : ""}` : <span className="studio-muted">n/a, {c.reason}</span>}
          </li>
        ))}
      </ul>
      {issues.length > 0 && (
        <details open={issues.length <= 6}>
          <summary>{issues.length} open item(s)</summary>
          <ul style={{ margin: 0, paddingLeft: 16, maxHeight: 220, overflow: "auto" }}>
            {issues.slice(0, 60).map((i, k) => (
              <li key={k}>
                <button type="button" className="studio-tab" style={{ padding: 0 }} onClick={() => onGo(i.tab, i.ownerId)}>
                  {i.blocker ? "⛔ " : ""}
                  {i.label}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {r.info.map((i) => (
        <p key={i} className="studio-muted">
          {i}
        </p>
      ))}
    </section>
  );
}

export default function ProductEditor() {
  const data = useLoaderData<typeof loader>() as LoaderData;
  const [search] = useSearchParams();
  const caps = new Set(data.caps);
  const baseline = data.product as ProductRecord;
  const [tab, setTab] = useState<string>(search.get("tab") ?? (search.get("variant") ? "variants" : "overview"));
  const [focusVariant, setFocusVariant] = useState<string | null>(search.get("variant"));
  const [productEdits, setProductEdits] = useState<Record<string, string | null>>({});
  const [variantEdits, setVariantEdits] = useState<VariantEdits>({});
  const [templateOverride, setTemplateOverride] = useState<TemplateId | null>(null);
  const [dialog, setDialog] = useState<null | { kind: "confirm"; changes: DirtyChange[]; impact: string } | { kind: "conflicts"; conflicts: Conflict[] } | { kind: "result"; res: Extract<SaveRes, { kind: "result" }> }>(null);
  const [resolutions, setResolutions] = useState<Record<string, "keep_current" | "overwrite">>({});
  const [serverErrors, setServerErrors] = useState<FieldError[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();

  const template = (templateOverride ?? data.template.template) as TemplateId;
  const family = data.families.find((f) => f.id === (productEdits.product_family ?? baseline.metafields.product_family));
  const famRecord = family ? { ...family, handle: "", template: null } : undefined;
  const provisioned = new Set(data.provisioned);

  // Exact field-level diff, recomputed locally on every edit.
  const changes = useMemo(() => {
    try {
      return collectChanges(baseline, productEdits, variantEdits);
    } catch {
      return [];
    }
  }, [baseline, productEdits, variantEdits]);
  const dirty = changes.length > 0;
  const variantErrors = useMemo(() => validateVariantEdits(baseline.variants, variantEdits), [baseline.variants, variantEdits]);
  const dup = useMemo(
    () => findDuplicateSkus(baseline.id, baseline.title, baseline.variants, variantEdits, { skuIndex: new Map(data.skuIndex), skuIndexComplete: data.skuIndexComplete }),
    [baseline, variantEdits, data.skuIndex, data.skuIndexComplete],
  );
  const duplicateRows = new Map(dup.duplicates.map((d) => [d.variantId, `Duplicate SKU: also on ${d.conflicts[0].productTitle} / ${d.conflicts[0].variantTitle}`]));

  // Warn before abandoning unsaved changes (in-app navigation and tab close).
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  useEffect(() => {
    const d = fetcher.data as { intent: string; res?: SaveRes | Record<string, unknown>; error?: string } | undefined;
    if (!d) return;
    if (d.intent === "error") {
      setMessage(d.error ?? "Something went wrong");
      return;
    }
    if (d.intent === "save" || d.intent === "restore") {
      const res = d.res as SaveRes;
      if (res.kind === "invalid") {
        setServerErrors(res.errors);
        setMessage("Fix the highlighted fields. Nothing was saved.");
      } else if (res.kind === "conflicts") setDialog({ kind: "conflicts", conflicts: res.conflicts });
      else if (res.kind === "confirm") setDialog({ kind: "confirm", changes: res.changes, impact: res.impact });
      else if (res.kind === "nothing_to_save") setMessage("Nothing to save.");
      else if (res.kind === "result") {
        setDialog({ kind: "result", res });
        setServerErrors([]);
        const savedOwnerFields = new Set(
          res.results.filter((r) => r.status === "saved").flatMap(() => res.changes.map((c) => `${c.ownerId}|${c.fieldId}`)),
        );
        if (res.status === "saved") {
          setProductEdits({});
          setVariantEdits({});
          setResolutions({});
        } else if (savedOwnerFields.size === 0) {
          // keep edits for retry
        }
        revalidator.revalidate();
      }
    } else {
      if (d.intent === "review") setMessage("Review state updated.");
      if (d.intent === "safety") setMessage("Safety verification recorded.");
      if (d.intent === "placements") setMessage("Media placements saved.");
      if (d.intent === "alt") setMessage((d.res as { ok: boolean; error?: string }).ok ? "Alt text saved." : `Alt text not saved: ${(d.res as { error?: string }).error}`);
      if (d.intent === "demo") setMessage("Simulation armed.");
      if (d.intent !== "preview") revalidator.revalidate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data]);

  const post = (body: Record<string, unknown>) => fetcher.submit(body as never, { method: "post", encType: "application/json" });
  const save = (confirmLive: boolean) => {
    setMessage(null);
    post({ intent: "save", changes: changes as unknown as Record<string, unknown>[], confirmLive, resolutions } as never);
  };
  const goTo = (t: string, owner?: string) => {
    setTab(t === "merchandising" || TABS.some((x) => x.id === t) ? t : "overview");
    if (owner && owner !== baseline.id) setFocusVariant(owner);
  };

  const errFor = (fieldId: string) => serverErrors.find((e) => e.field === fieldId && (!e.ownerId || e.ownerId === baseline.id))?.message ?? null;
  const disabledReason = (f: FieldDef): string | null => {
    if (!isProvisionedClient(f, provisioned)) return `Needs the custom.${(f.source as { key: string }).key} definition (pending approval)`;
    const need = f.editCapability ?? "content.edit";
    if (!caps.has(need)) return `Requires ${need} permission`;
    return null;
  };
  const refOptionsFor = (f: FieldDef) =>
    f.id === "product_family" ? data.families : f.id === "brand" ? data.brands : f.id === "division" ? data.divisions : undefined;

  const renderField = (f: FieldDef) => {
    const current = f.id in productEdits ? productEdits[f.id] : fieldValue(baseline, f);
    const inh = f.familyDefault && famRecord ? resolveField(f.id, { metafields: {}, seoTitle: null, seoDescription: null }, famRecord as never) : null;
    const inhLabel = inh?.value ? (data.brands.find((b) => b.id === inh.value)?.name ?? data.divisions.find((d) => d.id === inh.value)?.name ?? inh.value) : null;
    return (
      <FieldInput
        key={f.id}
        field={f}
        value={current}
        inherited={inh ? { value: inh.value, label: inhLabel } : null}
        onChange={(v) => setProductEdits((e) => ({ ...e, [f.id]: v }))}
        disabledReason={disabledReason(f)}
        error={errFor(f.id) ?? (f.id === "seoTitle" ? seoGuidance("title", current) : f.id === "seoDescription" ? seoGuidance("description", current) : null)}
        refOptions={refOptionsFor(f)}
        variantOptions={f.type === "variant_reference" ? baseline.variants.map((v) => ({ id: v.id, name: `${v.title}${v.availableForSale ? "" : " (sold out)"}` })) : undefined}
      />
    );
  };

  const reviewFor = (ch: Channel) => data.reviews.find((r) => r.channel === ch);
  const impact = liveImpact(baseline);
  const tabDirty = (t: string) =>
    t === "variants" ? Object.keys(variantEdits).length > 0 : changes.some((c) => c.ownerId === baseline.id && FIELD_BY_ID[c.fieldId]?.tab === t);
  const draftForPreview: ProductRecord = useMemo(() => {
    const p = structuredClone(baseline);
    for (const c of changes) {
      const f = FIELD_BY_ID[c.fieldId];
      if (c.ownerId === p.id) {
        if (f.source.kind === "metafield") p.metafields[f.source.key] = c.after;
        else if (c.fieldId === "seoTitle") p.seoTitle = c.after;
        else if (c.fieldId === "seoDescription") p.seoDescription = c.after;
        else (p as unknown as Record<string, unknown>)[c.fieldId] = c.after ?? "";
      } else {
        const v = p.variants.find((x) => x.id === c.ownerId);
        if (!v) continue;
        if (c.fieldId === "sku") v.sku = c.after;
        else if (c.fieldId === "price") v.price = c.after ?? v.price;
        else if (c.fieldId === "barcode") v.barcodes = [c.after ?? "", ...v.barcodes.slice(1)].filter(Boolean);
        else v.metafields[c.fieldId] = c.after;
      }
    }
    return p;
  }, [baseline, changes]);

  return (
    <div className="studio-page">
      <nav aria-label="Breadcrumb" className="studio-muted">
        <Link to={`/app${search.get("from") ?? ""}`}>Catalog</Link> / {baseline.title}
      </nav>
      <header className="studio-identity">
        {baseline.media[0]?.url ? <img src={baseline.media[0].url} alt="" /> : <span className="studio-thumb" aria-hidden="true">{baseline.title.slice(0, 1)}</span>}
        <div>
          <h1 style={{ margin: 0, fontSize: 20 }}>{baseline.title}</h1>
          <span className="studio-pill">Shopify: {baseline.status.toLowerCase()}</span>{" "}
          <span className="studio-pill" data-tone="info">
            DTC review: {REVIEW_LABELS[(reviewFor("dtc")?.state ?? "incomplete") as ReviewState]}
          </span>{" "}
          {data.wholesale && (
            <span className="studio-pill" data-tone="info">
              Wholesale review: {REVIEW_LABELS[(reviewFor("wholesale")?.state ?? "incomplete") as ReviewState]}
            </span>
          )}{" "}
          <span className="studio-pill">Template: {TEMPLATES[template].label}</span>
          {data.template.mappingTask && <span className="studio-pill" data-tone="warning"> Family template not set (mapping task)</span>}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <s-button onClick={() => setTab("preview")}>Preview</s-button>
          <s-button variant="secondary" href={`shopify://admin/products/${baseline.id.split("/").pop()}`} target="_blank">
            Open in Shopify
          </s-button>
        </div>
      </header>

      {impact !== "not_live" && (
        <s-banner tone="warning" heading={impact === "live" ? "This product is live" : "This product may be live"}>
          Saving here changes Shopify immediately{impact === "live" ? ` on ${(baseline.publications ?? []).filter((p) => p.isPublished).map((p) => p.name).join(", ")}` : " (publication state is unknown)"}. Studio review does not stage
          edits or control publishing; publish and unpublish in Shopify.
        </s-banner>
      )}
      {message && (
        <div role="status" className="studio-card" style={{ margin: "8px 0" }}>
          {message}{" "}
          <button type="button" onClick={() => setMessage(null)} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      <div className="studio-layout">
        <main>
          <div className="studio-tabs" role="tablist" aria-label="Editor sections">
            {TABS.filter((t) => t.id !== "wholesale" || caps.has("wholesale.read")).map((t) => (
              <button key={t.id} id={`tab-${t.id}`} className="studio-tab" role="tab" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} onClick={() => setTab(t.id)}>
                {t.label}
                {tabDirty(t.id) && <span className="studio-dirty"> •</span>}
              </button>
            ))}
          </div>
          <section className="studio-card" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "overview" && (
              <div className="studio-fields">
                {fieldsForTab("overview", template).filter((f) => f.id !== "tags").map(renderField)}
                <div>
                  <strong>Shopify category:</strong> {baseline.category ?? <span className="studio-err">Not set (set it in Shopify)</span>}
                </div>
                <div>
                  <strong>Collections:</strong>{" "}
                  {(baseline.collections ?? []).length
                    ? baseline.collections!.map((c) => (
                        <span key={c.id} className="studio-pill" style={{ marginRight: 4 }}>
                          {c.title}
                          {c.automated ? " (automated, read-only)" : ""}
                        </span>
                      ))
                    : <span className="studio-muted">None loaded</span>}
                </div>
                <div>
                  <strong>Tags</strong> (read-only, drive automated collections): {baseline.tags.join(", ") || "none"}
                </div>
                <TemplateSwitcher current={template} original={data.template.template as TemplateId} values={{ ...baseline.metafields, ...productEdits }} onSwitch={setTemplateOverride} />
              </div>
            )}
            {tab === "merchandising" && (
              <div className="studio-fields">
                <p className="studio-muted">{TEMPLATES[template].storefrontBehavior}.</p>
                {fieldsForTab("merchandising", template).map(renderField)}
              </div>
            )}
            {tab === "media" && (
              <MediaTab
                product={baseline}
                placements={data.placements}
                canEdit={caps.has("content.edit")}
                onSavePlacements={(placements) => post({ intent: "placements", placements })}
                onSaveAlt={(mediaId, alt) => post({ intent: "alt", mediaId, alt })}
                onChanged={() => revalidator.revalidate()}
              />
            )}
            {tab === "variants" && (
              <VariantGrid
                variants={baseline.variants}
                edits={variantEdits}
                onEdits={setVariantEdits}
                canSku={caps.has("sku.edit")}
                canPrice={caps.has("pricing.edit")}
                showSeries={template === "bippits"}
                rankProvisioned={provisioned.has("variant:display_rank")}
                errors={[...variantErrors, ...serverErrors.filter((e) => e.ownerId && e.ownerId !== baseline.id)]}
                duplicateRows={duplicateRows}
                galleryCounts={{}}
                focusVariantId={focusVariant}
              />
            )}
            {tab === "details" && <div className="studio-fields">{fieldsForTab("details", template).map(renderField)}</div>}
            {tab === "safety" && (
              <SafetyTab
                fields={fieldsForTab("safety", template).filter((f) => f.source.kind !== "app_db" && f.id !== "safety_warning")}
                renderField={renderField}
                warnings={data.warnings}
                warningValue={"safety_warning" in productEdits ? productEdits.safety_warning : (baseline.metafields.safety_warning ?? null)}
                onWarning={(v) => setProductEdits((e) => ({ ...e, safety_warning: v }))}
                canEdit={caps.has("safety.edit")}
                safety={data.safety}
                toysApplicable={data.dtc.categories.find((c) => c.id === "safety")?.applicable ?? false}
                onVerify={(v) => post({ intent: "safety_verify", ...v })}
                onClear={() => post({ intent: "safety_clear" })}
              />
            )}
            {tab === "cross_selling" && (
              <div className="studio-fields">
                <p className="studio-muted">Enter Shopify product IDs, one per line. Self-links and duplicates are rejected. Shopify Search &amp; Discovery recommendations were not found on this store.</p>
                {fieldsForTab("cross_selling", template).map(renderField)}
              </div>
            )}
            {tab === "wholesale" && caps.has("wholesale.read") && (
              <div className="studio-fields">
                {baseline.tags.includes("channel:wholesale-only") !== (baseline.metafields.sales_channel === "Wholesale") && (
                  <s-banner tone="warning" heading="Sales channel and tag disagree">
                    The storefront hides wholesale-only products using the tag channel:wholesale-only. Tags are read-only in Studio v1, so update the tag in Shopify to keep them in step.
                  </s-banner>
                )}
                {fieldsForTab("wholesale", template).filter((f) => f.source.kind !== "app_db").map(renderField)}
                <p>
                  <strong>Wholesale pricing:</strong> no B2B catalog exists yet. Prices are never derived from the DTC price. <a href="shopify://admin/catalogs" target="_blank" rel="noreferrer">Open catalogs in Shopify</a>
                </p>
                <p className="studio-muted">Sell sheets, training and retailer assets are stored in authenticated storage with expiring links (integration pending; see docs).</p>
              </div>
            )}
            {tab === "seo" && (
              <div className="studio-fields">
                {fieldsForTab("seo", template).map(renderField)}
                <div className="studio-card" aria-label="Search snippet preview">
                  <div style={{ color: "#1a0dab", fontSize: 16 }}>{resolveField("seoTitle", draftForPreview, famRecord as never).value ?? draftForPreview.title}</div>
                  <div style={{ color: "#006621" }}>bumpabuilt.com/products/{baseline.handle}</div>
                  <div>{resolveField("seoDescription", draftForPreview, famRecord as never).value ?? <span className="studio-muted">No description; search engines will pick text from the page.</span>}</div>
                </div>
              </div>
            )}
            {tab === "preview" && (
              <PreviewPanel
                saved={baseline}
                draft={draftForPreview}
                dirty={dirty}
                storefrontConnected={data.storefrontPreview}
                onCreateCode={(variantId) => post({ intent: "preview", variantId, channel: "dtc", draft: dirty ? draftForPreview : null })}
                code={(fetcher.data as { intent?: string; res?: { code: string; expiresAt: number } })?.intent === "preview" ? (fetcher.data as { res: { code: string; expiresAt: number } }).res : null}
              />
            )}
          </section>

          {dirty && (
            <div className="studio-savebar" role="region" aria-label="Unsaved changes">
              <span>
                {changes.length} unsaved change(s) on {new Set(changes.map((c) => c.ownerId)).size} record(s){data.mode === "demo" ? " · saves are simulated" : ""}
              </span>
              <span style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setProductEdits({});
                    setVariantEdits({});
                    setTemplateOverride(null);
                    setServerErrors([]);
                  }}
                >
                  Discard
                </button>
                <button type="button" className="primary" disabled={fetcher.state !== "idle" || variantErrors.length > 0} onClick={() => save(false)}>
                  {fetcher.state !== "idle" ? "Saving…" : "Review and save"}
                </button>
              </span>
            </div>
          )}
        </main>

        <aside className="studio-aside" aria-label="Readiness">
          <ReadinessCard r={data.dtc as Readiness} label="DTC" onGo={goTo} />
          {data.wholesale && caps.has("wholesale.read") && <ReadinessCard r={data.wholesale as Readiness} label="Wholesale" onGo={goTo} />}
          <section className="studio-card">
            <h2>Review</h2>
            {(["dtc", "wholesale"] as Channel[])
              .filter((ch) => ch === "dtc" || (data.wholesale && caps.has("wholesale.read")))
              .map((ch) => {
                const r = reviewFor(ch);
                const state = (r?.state ?? "incomplete") as ReviewState;
                return (
                  <div key={ch} style={{ marginBottom: 8 }}>
                    <strong>{ch === "dtc" ? "DTC" : "Wholesale"}:</strong> {REVIEW_LABELS[state]} {r?.reason && <span className="studio-muted">({r.reason})</span>}
                    <div style={{ display: "flex", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                      {caps.has("review.submit") && ["incomplete", "ready_for_review", "changes_requested"].includes(state) && (
                        <s-button disabled={dirty || undefined} onClick={() => post({ intent: "submit", channel: ch })}>
                          Submit for review
                        </s-button>
                      )}
                      {caps.has("review.decide") && state === "in_review" && (
                        <>
                          <s-button variant="primary" onClick={() => post({ intent: "decide", channel: ch, decision: "approve" })}>
                            Approve
                          </s-button>
                          <s-button
                            tone="critical"
                            onClick={() => {
                              const reason = window.prompt("What needs to change?");
                              if (reason) post({ intent: "decide", channel: ch, decision: "request_changes", reason });
                            }}
                          >
                            Request changes
                          </s-button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            <p className="studio-muted">Approval never publishes or unpublishes. Shopify status: {baseline.status.toLowerCase()}.</p>
            <p className="studio-muted">Last checked {new Date(data.checkedAt).toLocaleTimeString()}.</p>
          </section>
          {data.ops.length > 0 && (
            <section className="studio-card">
              <h2>Recent saves</h2>
              {data.ops.map((o) => (
                <div key={o.id} style={{ marginBottom: 6 }}>
                  {new Date(o.createdAt).toLocaleTimeString()} · {o.kind} · <strong>{o.status}</strong>
                  {data.mode === "demo" && <span className="studio-pill"> Simulated</span>}
                  <div style={{ display: "flex", gap: 6 }}>
                    {(o.status === "partial" || o.status === "failed") && (
                      <s-button variant="tertiary" onClick={() => post({ intent: "retry", operationId: o.id })}>
                        Retry unfinished
                      </s-button>
                    )}
                    {(o.status === "saved" || o.status === "partial") && o.kind === "save" && (
                      <s-button variant="tertiary" onClick={() => window.confirm("Restore the values from before this save? Only fields that still match this save's output are restored.") && post({ intent: "restore", operationId: o.id, confirmLive: true })}>
                        Restore previous values
                      </s-button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          )}
          {data.mode === "demo" && (
            <section className="studio-card">
              <h2>Demo controls</h2>
              <p className="studio-muted">Simulate failures to see recovery. Nothing here reaches Shopify.</p>
              <s-stack direction="block" gap="small-200">
                <s-button variant="tertiary" onClick={() => post({ intent: "demo_fail", op: "StudioMetafieldsSet", kind: "user_error" })}>
                  Fail the next metafield batch
                </s-button>
                <s-button variant="tertiary" onClick={() => post({ intent: "demo_fail", op: "StudioVariantsBulkUpdate", kind: "transport" , times: 4 })}>
                  Fail the next variant update (network)
                </s-button>
                <s-button variant="tertiary" onClick={() => post({ intent: "demo_native_edit" })}>
                  Simulate a headline edit in Shopify
                </s-button>
              </s-stack>
            </section>
          )}
        </aside>
      </div>

      {dialog?.kind === "confirm" && (
        <dialog className="studio-dialog" open aria-labelledby="confirm-title">
          <header>
            <strong id="confirm-title">{dialog.impact === "live" ? "These changes go live immediately" : "These changes may go live immediately"}</strong>
          </header>
          <div className="body">
            <p>
              {dialog.changes.length} change(s) across {new Set(dialog.changes.map((c) => c.ownerId)).size} record(s). Shopify updates the storefront as soon as each step saves. Studio review will not hold
              these back.
            </p>
            <DiffTable changes={dialog.changes} />
          </div>
          <footer>
            <button type="button" onClick={() => setDialog(null)}>
              Cancel (nothing is written)
            </button>
            <button
              type="button"
              onClick={() => {
                setDialog(null);
                save(true);
              }}
            >
              Save to Shopify now
            </button>
          </footer>
        </dialog>
      )}
      {dialog?.kind === "conflicts" && (
        <dialog className="studio-dialog" open aria-labelledby="conflict-title">
          <header>
            <strong id="conflict-title">Someone changed these in Shopify while you were editing</strong>
          </header>
          <div className="body">
            <table className="studio-diff">
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Field</th>
                  <th>When you opened it</th>
                  <th>In Shopify now</th>
                  <th>Your value</th>
                  <th>Keep</th>
                </tr>
              </thead>
              <tbody>
                {dialog.conflicts.map((c) => {
                  const key = `${c.ownerId}|${c.fieldId}`;
                  return (
                    <tr key={key}>
                      <td>{c.ownerLabel}</td>
                      <td>{FIELD_BY_ID[c.fieldId]?.label ?? c.fieldId}</td>
                      <td>{c.baseline ?? "—"}</td>
                      <td>{c.current ?? "—"}</td>
                      <td>{c.proposed ?? "—"}</td>
                      <td>
                        <select aria-label={`Resolution for ${c.fieldId}`} value={resolutions[key] ?? ""} onChange={(e) => setResolutions((r) => ({ ...r, [key]: e.currentTarget.value as "keep_current" | "overwrite" }))}>
                          <option value="">Choose…</option>
                          <option value="keep_current">Shopify's current value</option>
                          <option value="overwrite">My value</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer>
            <button type="button" onClick={() => setDialog(null)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={dialog.conflicts.some((c) => !resolutions[`${c.ownerId}|${c.fieldId}`])}
              onClick={() => {
                setDialog(null);
                save(false);
              }}
            >
              Continue
            </button>
          </footer>
        </dialog>
      )}
      {dialog?.kind === "result" && (
        <dialog className="studio-dialog" open aria-labelledby="result-title">
          <header>
            <strong id="result-title">
              {dialog.res.status === "saved" ? "Saved" : dialog.res.status === "partial" ? "Partly saved" : "Not saved"}
              {dialog.res.simulated ? " (simulated, not sent to Shopify)" : ""}
            </strong>
          </header>
          <div className="body">
            <p>
              Steps: {dialog.res.results.filter((r) => r.status === "saved").length} saved, {dialog.res.results.filter((r) => r.status === "failed").length} failed,{" "}
              {dialog.res.results.filter((r) => r.status === "conflicted").length} conflicted, {dialog.res.results.filter((r) => r.status === "skipped").length} skipped. Each step is a separate commit;
              saved steps are not rolled back.
            </p>
            <ul>
              {dialog.res.results.map((r) => (
                <li key={r.stepId}>
                  {r.stepId}: <strong>{r.status}</strong>
                  {r.message ? ` · ${r.message}` : ""}
                </li>
              ))}
            </ul>
            {dialog.res.status !== "saved" && <p>Your unsaved edits are still here. Use “Retry unfinished” in Recent saves to retry only the failed steps.</p>}
          </div>
          <footer>
            <span />
            <button type="button" onClick={() => setDialog(null)}>
              Close
            </button>
          </footer>
        </dialog>
      )}
      {blocker.state === "blocked" && (
        <dialog className="studio-dialog" open aria-labelledby="leave-title">
          <header>
            <strong id="leave-title">Leave without saving?</strong>
          </header>
          <div className="body">You have {changes.length} unsaved change(s). They will be lost.</div>
          <footer>
            <button type="button" onClick={() => blocker.reset()}>
              Stay
            </button>
            <button type="button" onClick={() => blocker.proceed()}>
              Discard and leave
            </button>
          </footer>
        </dialog>
      )}
    </div>
  );
}

function isProvisionedClient(f: FieldDef, keys: Set<string>) {
  return f.source.kind !== "metafield" || keys.has(`${f.owner}:${f.source.key}`);
}

function DiffTable({ changes }: { changes: DirtyChange[] }) {
  return (
    <table className="studio-diff">
      <thead>
        <tr>
          <th>Record</th>
          <th>Field</th>
          <th>Before</th>
          <th>After</th>
        </tr>
      </thead>
      <tbody>
        {changes.map((c, i) => (
          <tr key={i}>
            <td>{c.ownerLabel}</td>
            <td>{FIELD_BY_ID[c.fieldId]?.label ?? c.fieldId}</td>
            <td>
              <del>{c.before ?? "—"}</del>
            </td>
            <td>
              <ins>{c.after ?? "(cleared)"}</ins>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TemplateSwitcher({ current, original, values, onSwitch }: { current: TemplateId; original: TemplateId; values: Record<string, unknown>; onSwitch: (t: TemplateId | null) => void }) {
  const [pending, setPending] = useState<TemplateId | null>(null);
  const diff = pending ? templateSwitchDiff(current, pending, values) : null;
  return (
    <div className="studio-card">
      <strong>Template preview.</strong> The template comes from the product family, so it is the same for every product in the family. Try another template to see which fields change. Hidden values are kept and
      excluded from scoring.
      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
        <select aria-label="Preview template" value={pending ?? current} onChange={(e) => setPending(e.currentTarget.value as TemplateId)}>
          {Object.values(TEMPLATES).map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        {pending && pending !== current && (
          <button
            type="button"
            onClick={() => {
              onSwitch(pending === original ? null : pending);
              setPending(null);
            }}
          >
            Switch view to {TEMPLATES[pending].label}
          </button>
        )}
      </div>
      {diff && pending !== current && (
        <p className="studio-muted">
          Shown: {diff.shown.map((id) => FIELD_BY_ID[id].label).join(", ") || "none"}. Hidden: {diff.hidden.map((id) => FIELD_BY_ID[id].label).join(", ") || "none"}.
          {diff.hiddenWithValues.length ? ` Values kept for: ${diff.hiddenWithValues.map((id) => FIELD_BY_ID[id].label).join(", ")}.` : ""}
        </p>
      )}
    </div>
  );
}

function MediaTab({
  product,
  placements,
  canEdit,
  onSavePlacements,
  onSaveAlt,
  onChanged,
}: {
  product: ProductRecord;
  placements: { role: string; mediaId: string }[];
  canEdit: boolean;
  onSavePlacements: (p: { role: string; mediaId: string }[]) => void;
  onSaveAlt: (mediaId: string, alt: string) => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [detachMsg, setDetachMsg] = useState<string | null>(null);
  const detach = async (mediaId: string) => {
    if (!window.confirm("Detach this image from this product? The file stays in Shopify Files and on any other product that uses it.")) return;
    setBusy(mediaId);
    const r = await mediaCall(product.id, { intent: "detach", mediaId });
    setBusy(null);
    setDetachMsg(r.ok ? "Image detached from this product." : `Not detached: ${r.error}`);
    if (r.ok) onChanged();
  };
  const derived = placements.length ? placements : product.media.filter((m) => m.mediaContentType === "IMAGE").slice(0, 2).map((m, i) => ({ role: i === 0 ? "hero" : "alternate", mediaId: m.id }));
  const [local, setLocal] = useState(derived);
  const [alts, setAlts] = useState<Record<string, string>>({});
  const roleOf = (id: string) => local.filter((p) => p.mediaId === id).map((p) => p.role);
  return (
    <div className="studio-fields">
      <p className="studio-muted">
        Assign roles to existing Shopify media. Hero and alternate are required for DTC. Assigning a role never reorders the native gallery; removing a role only detaches it and never deletes the file. Upload new
        images below. Detach removes the image from this product only; the file stays in Shopify Files for any other product that uses it.{" "}
        {placements.length ? "" : "Roles below are derived from gallery order until you save them."}
      </p>
      {canEdit && <MediaUpload productId={product.id} onDone={onChanged} />}
      <table className="studio-grid">
        <thead>
          <tr>
            <th>Media</th>
            <th>Status</th>
            <th>Roles</th>
            <th>Alt text (shared by every product using this file)</th>
            {canEdit && <th>Detach</th>}
          </tr>
        </thead>
        <tbody>
          {product.media.slice(0, 40).map((m) => (
            <tr key={m.id}>
              <td>{m.url ? <img className="studio-thumb" src={m.url} alt="" /> : <span className="studio-thumb">{m.mediaContentType.slice(0, 1)}</span>}</td>
              <td>{m.status === "READY" ? "Processed" : m.status === "FAILED" ? <span className="studio-err">Failed (no credit)</span> : "Processing (no credit yet)"}</td>
              <td>
                <select
                  aria-label={`Role for media ${m.id}`}
                  disabled={!canEdit}
                  value={roleOf(m.id)[0] ?? ""}
                  onChange={(e) => {
                    const role = e.currentTarget.value;
                    const rest = local.filter((p) => p.mediaId !== m.id && (role === "" || p.role !== role || ["in_use", "lifestyle", "detail", "group"].includes(role)));
                    setLocal(role ? [...rest, { role, mediaId: m.id }] : rest);
                  }}
                >
                  <option value="">No role</option>
                  {PLACEMENT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input aria-label={`Alt text for media ${m.id}`} disabled={!canEdit} value={alts[m.id] ?? m.alt ?? ""} onChange={(e) => setAlts((a) => ({ ...a, [m.id]: e.currentTarget.value }))} />
                {alts[m.id] !== undefined && alts[m.id] !== (m.alt ?? "") && (
                  <button type="button" onClick={() => window.confirm("Alt text is shared by every product and variant that uses this file. Save it?") && onSaveAlt(m.id, alts[m.id])}>
                    Save alt
                  </button>
                )}
              </td>
              {canEdit && (
                <td>
                  <button type="button" disabled={busy === m.id} onClick={() => detach(m.id)} aria-label={`Detach media ${m.id} from this product`}>
                    {busy === m.id ? "Detaching…" : "Detach"}
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {detachMsg && <p role="status">{detachMsg}</p>}
      {product.media.length > 40 && <p className="studio-muted">Showing 40 of {product.media.length} media items.</p>}
      {canEdit && (
        <div>
          <s-button onClick={() => onSavePlacements(local)}>Save role assignments</s-button>
        </div>
      )}
    </div>
  );
}

async function mediaCall(productId: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; status?: string; demo?: boolean; target?: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] } }> {
  try {
    const res = await fetch(`/app/products/${encodeURIComponent(productId)}/media`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { ok: false, error: "The connection dropped. Retry; nothing will be created twice." };
  }
}

/** Upload: stage, send the bytes straight to Shopify, then create and attach. Retries reuse the same key. */
function MediaUpload({ productId, onDone }: { productId: string; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [alt, setAlt] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [state, setState] = useState<{ phase: "idle" | "working" | "failed" | "done"; message?: string; resourceUrl?: string }>({ phase: "idle" });

  const run = async () => {
    if (!file) return;
    setState({ phase: "working", message: "Uploading…" });
    let resourceUrl = state.resourceUrl;
    if (!resourceUrl) {
      const staged = await mediaCall(productId, { intent: "stage", file: { filename: file.name, mimeType: file.type, fileSize: file.size } });
      if (!staged.ok || !staged.target) return setState({ phase: "failed", message: staged.error ?? "Could not start the upload" });
      if (!staged.demo) {
        const form = new FormData();
        for (const p of staged.target.parameters) form.append(p.name, p.value);
        form.append("file", file);
        const up = await fetch(staged.target.url, { method: "POST", body: form }).catch(() => null);
        if (!up || !up.ok) return setState({ phase: "failed", message: "The upload to Shopify failed. Retry." });
      }
      resourceUrl = staged.target.resourceUrl;
    }
    const r = await mediaCall(productId, { intent: "attach", resourceUrl, filename: file.name, alt: alt || null, key });
    if (r.ok) {
      setState({ phase: "done", message: "Image added. It counts toward readiness once Shopify finishes processing it." });
      setFile(null);
      setAlt("");
      setKey(crypto.randomUUID());
      onDone();
    } else {
      // A file Shopify could not process needs a fresh upload; anything else retries the same step.
      const reupload = /could not process/i.test(r.error ?? "");
      setState({ phase: "failed", message: r.error ?? "Upload failed", resourceUrl: reupload ? undefined : resourceUrl });
    }
  };

  return (
    <fieldset className="studio-card">
      <legend>
        <strong>Add an image</strong>
      </legend>
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Choose an image" onChange={(e) => { setFile(e.currentTarget.files?.[0] ?? null); setState({ phase: "idle" }); }} />
      <label>
        Alt text <input value={alt} onChange={(e) => setAlt(e.currentTarget.value)} aria-label="Alt text for the new image" />
      </label>
      <button type="button" disabled={!file || state.phase === "working"} onClick={run}>
        {state.phase === "failed" ? "Retry upload" : "Upload"}
      </button>
      {state.message && <p role="status" className={state.phase === "failed" ? "studio-err" : undefined}>{state.message}</p>}
    </fieldset>
  );
}

function SafetyTab(props: {
  fields: FieldDef[];
  renderField: (f: FieldDef) => React.ReactNode;
  warnings: { code: string; text: string }[];
  warningValue: string | null;
  onWarning: (v: string | null) => void;
  canEdit: boolean;
  safety: { reviewer: string; sourceReference: string; evidenceNote: string | null; noWarningApplicable: boolean; verifiedAt: string } | null;
  toysApplicable: boolean;
  onVerify: (v: { reviewer: string; sourceReference: string; evidenceNote: string | null; noWarningApplicable: boolean; verifiedAt: string }) => void;
  onClear: () => void;
}) {
  const selected = new Set((props.warningValue ?? "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean));
  const [form, setForm] = useState({ reviewer: props.safety?.reviewer ?? "", sourceReference: props.safety?.sourceReference ?? "", evidenceNote: props.safety?.evidenceNote ?? "", noWarningApplicable: props.safety?.noWarningApplicable ?? false, verifiedAt: props.safety?.verifiedAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10) });
  return (
    <div className="studio-fields">
      {!props.toysApplicable && <s-banner tone="info">Safety scoring applies only to the Toys &amp; Collectibles division. Fields remain editable.</s-banner>}
      <s-banner tone="warning">Studio never writes or certifies safety statements. Hazard flags record a source-backed determination; empty means not assessed.</s-banner>
      {props.fields.map(props.renderField)}
      <fieldset className="studio-card">
        <legend>
          <strong>Public warning text</strong> (custom.safety_warning, from the approved library only)
        </legend>
        {props.warnings.length === 0 && <p className="studio-muted">No approved warning entries yet. An administrator adds them in Settings → Warning library.</p>}
        {props.warnings.map((w) => (
          <label key={w.code} style={{ display: "block" }}>
            <input
              type="checkbox"
              disabled={!props.canEdit}
              checked={selected.has(w.text)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.currentTarget.checked) next.add(w.text);
                else next.delete(w.text);
                props.onWarning(next.size ? [...next].join("\n\n") : null);
              }}
            />{" "}
            <strong>{w.code}</strong>: {w.text}
          </label>
        ))}
        {[...selected].filter((s) => !props.warnings.some((w) => w.text === s)).length > 0 && (
          <p className="studio-err">The current text contains wording that is not in the approved library. Saving requires library entries only.</p>
        )}
      </fieldset>
      <fieldset className="studio-card">
        <legend>
          <strong>Verification (internal, never published)</strong>
        </legend>
        {props.safety ? (
          <p>
            Verified {new Date(props.safety.verifiedAt).toLocaleDateString()} by {props.safety.reviewer}, source: {props.safety.sourceReference}
            {props.safety.noWarningApplicable ? ". Affirmed: no warning applicable." : "."}
          </p>
        ) : (
          <p className="studio-err">Not verified. This blocks submission for Toys products.</p>
        )}
        {props.canEdit && (
          <div className="studio-fields">
            <s-text-field label="Reviewer" value={form.reviewer} onInput={(e) => setForm({ ...form, reviewer: e.currentTarget.value })} />
            <s-text-field label="Source reference (test report, certificate)" value={form.sourceReference} onInput={(e) => setForm({ ...form, sourceReference: e.currentTarget.value })} />
            <s-date-field label="Verification date" value={form.verifiedAt} onInput={(e) => setForm({ ...form, verifiedAt: e.currentTarget.value })} />
            <s-text-area label="Internal evidence notes" details="Stored in Studio only. Never written to Shopify." value={form.evidenceNote} onInput={(e) => setForm({ ...form, evidenceNote: e.currentTarget.value })} />
            <s-checkbox label="Source-backed: no warning is applicable" checked={form.noWarningApplicable || undefined} onChange={(e) => setForm({ ...form, noWarningApplicable: e.currentTarget.checked })} />
            <div style={{ display: "flex", gap: 8 }}>
              <s-button onClick={() => props.onVerify({ ...form, evidenceNote: form.evidenceNote || null, verifiedAt: new Date(form.verifiedAt).toISOString() })} disabled={!form.reviewer || !form.sourceReference || undefined}>
                Record verification
              </s-button>
              {props.safety && (
                <s-button tone="critical" variant="tertiary" onClick={props.onClear}>
                  Remove verification
                </s-button>
              )}
            </div>
          </div>
        )}
      </fieldset>
    </div>
  );
}

