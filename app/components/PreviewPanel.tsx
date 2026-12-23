import { useMemo, useState } from "react";
import { variantPhotos } from "../lib/domain/photos";
import type { ProductRecord } from "../lib/domain/types";
import { displayOrder, resolveSelection, seriesGroups } from "../lib/domain/variants";

/**
 * FR-07 fallback: "Studio approximation". This is NOT the Next.js storefront and
 * does not pass the live preview test. When the storefront integration is
 * connected, the Open storefront preview button issues a single-use code.
 */
export function PreviewPanel({
  saved,
  draft,
  dirty,
  storefrontConnected,
  onCreateCode,
  code,
}: {
  saved: ProductRecord;
  draft: ProductRecord;
  dirty: boolean;
  storefrontConnected: boolean;
  onCreateCode: (variantId: string | null) => void;
  code: { code: string; expiresAt: number } | null;
}) {
  const [source, setSource] = useState<"unsaved" | "saved">(dirty ? "unsaved" : "saved");
  const [width, setWidth] = useState<390 | 1440>(390);
  const [explicit, setExplicit] = useState<string | null>(null);
  const p = source === "unsaved" ? draft : saved;
  const selection = useMemo(() => resolveSelection(p.variants, p.metafields.preferred_variant ?? null, explicit), [p, explicit]);
  const selected = p.variants.find((v) => v.id === selection.variantId) ?? null;
  const photos = selected ? variantPhotos(p, selected) : [];
  const [photoId, setPhotoId] = useState<string | null>(null);
  // A photo picked on one character does not carry over to the next.
  const photo = photos.find((m) => m.id === photoId) ?? photos[0];
  const mainUrl = photo?.url ?? selected?.imageUrl;
  const groups = seriesGroups(p.variants);
  const purchasable = selection.kind === "variant" ? !!selected?.availableForSale : false;

  return (
    <div className="studio-fields">
      <s-banner tone="info" heading="Studio approximation">
        This preview is drawn by Studio, not by the Bumpa Next.js storefront components, so it does not count as a storefront preview test.
        {storefrontConnected ? " Use “Open storefront preview” for the real components." : " The storefront preview integration is not connected yet (needs Next.js repository access)."}
      </s-banner>
      <s-stack direction="inline" gap="base" alignItems="center">
        <label>
          Data:{" "}
          <select value={source} onChange={(e) => setSource(e.currentTarget.value as "saved" | "unsaved")}>
            <option value="saved">Saved in Shopify</option>
            <option value="unsaved" disabled={!dirty}>
              Unsaved edits
            </option>
          </select>
        </label>
        <label>
          Width:{" "}
          <select value={width} onChange={(e) => setWidth(Number(e.currentTarget.value) as 390 | 1440)}>
            <option value={390}>Mobile 390 px</option>
            <option value={1440}>Desktop 1440 px</option>
          </select>
        </label>
        <span className="studio-pill" data-tone={source === "unsaved" ? "warning" : "success"}>
          {source === "unsaved" ? "Unsaved data" : p.status === "ACTIVE" ? "Saved, public" : "Saved, not public"}
        </span>
        <s-button disabled={!storefrontConnected || undefined} onClick={() => onCreateCode(selection.variantId)}>
          Open storefront preview
        </s-button>
      </s-stack>
      {code && <p className="studio-muted">Preview code issued; it expires at {new Date(code.expiresAt).toLocaleTimeString()} and works once.</p>}
      <div style={{ overflowX: "auto" }}>
        <div className="studio-preview-frame" style={{ width, margin: "0 auto", padding: 16 }} aria-label={`Preview at ${width} pixels`}>
          <div style={{ display: width === 1440 ? "grid" : "block", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
            <div aria-label="Gallery">
              <div style={{ background: "#f3f0ff", borderRadius: 12, aspectRatio: "1", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 48 }}>
                {mainUrl ? <img src={mainUrl} alt={photo?.alt ?? selected?.title ?? ""} style={{ maxWidth: "100%", maxHeight: "100%" }} /> : (selected?.title ?? p.title).slice(0, 1)}
              </div>
              {photos.length > 1 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                  {photos.map((m, i) => (
                    <button key={m.id} type="button" className="studio-photo-pick" aria-label={`Show photo ${i + 1} of ${photos.length}`} aria-pressed={m.id === photo?.id} onClick={() => setPhotoId(m.id)}>
                      {m.url ? <img className="studio-thumb" src={m.url} alt="" /> : <span className="studio-thumb">{i + 1}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h2 style={{ margin: "8px 0 0" }}>{p.title}</h2>
              {p.metafields.tagline && <p style={{ fontStyle: "italic" }}>{p.metafields.tagline}</p>}
              {p.metafields.short_pitch && <p>{p.metafields.short_pitch}</p>}
              <p style={{ fontSize: 18, fontWeight: 700 }}>{selected ? `$${selected.price}` : ""}</p>
              {p.variants.length > 1 && (
                <div aria-label="Character picker">
                  {Object.entries(groups).map(([series, vs]) => (
                    <div key={series}>
                      <div className="studio-muted" style={{ marginTop: 6 }}>
                        {series}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {vs.map((v) => (
                          <button
                            type="button"
                            key={v.id}
                            className="studio-char-card"
                            aria-pressed={v.id === selection.variantId}
                            data-soldout={!v.availableForSale}
                            onClick={() => setExplicit(v.id)}
                            title={v.availableForSale ? v.title : `${v.title} (sold out)`}
                          >
                            {v.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <p className="studio-muted">
                Selected: {selected?.title ?? "none"} ({selection.kind === "variant" ? selection.reason.replace(/_/g, " ") : "all sold out"})
              </p>
              <button type="button" disabled={!purchasable} style={{ padding: "10px 16px", borderRadius: 8 }}>
                {purchasable ? "Add to cart" : "Sold out"}
              </button>
              {selected && <p className="studio-muted">Add to cart would use variant {selected.id.split("/").pop()}.</p>}
            </div>
          </div>
          <hr />
          <div aria-label="Collection card" style={{ width: 200, border: "1px solid #e3e3e3", borderRadius: 12, padding: 8, background: p.metafields.card_color ?? "#fff" }}>
            <div style={{ aspectRatio: "1", background: "#f3f0ff", borderRadius: 8 }} />
            {p.metafields.badge && <span className="studio-pill">{p.metafields.badge}</span>}
            <div style={{ fontWeight: 600 }}>{p.title}</div>
            <div>from ${displayOrder(p.variants)[0]?.price}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
