import { useEffect, useMemo, useRef, useState } from "react";
import { FIELD_BY_ID } from "../lib/domain/fields";
import { photoFields, variantPhotoIds } from "../lib/domain/photos";
import type { MediaItem, VariantRecord } from "../lib/domain/types";
import {
  baselineValue,
  displayOrder,
  fillSelected,
  moveRow,
  moveRowTo,
  preflightPaste,
  ranksFromOrder,
  type VariantColumn,
  type VariantEdits,
  type VariantField,
  type PastePreflight,
} from "../lib/domain/variants";
import type { FieldError } from "../lib/domain/validation";
import { VariantPhotosDialog } from "./VariantPhotosDialog";

export interface VariantGridProps {
  variants: VariantRecord[];
  edits: VariantEdits;
  onEdits: (e: VariantEdits) => void;
  canSku: boolean;
  canPrice: boolean;
  showSeries: boolean;
  rankProvisioned: boolean;
  errors: FieldError[];
  duplicateRows: Map<string, string>;
  productId: string;
  media: MediaItem[];
  canPhotos: boolean;
  galleryProvisioned: boolean;
  /** Product media changed (an upload finished), so the page data needs a refresh. */
  onMediaChanged: () => void;
  focusVariantId?: string | null;
}

const COLS: { col: VariantColumn; label: string; width?: number }[] = [
  { col: "sku", label: "SKU" },
  { col: "category", label: "Series" },
  { col: "price", label: "Base price (USD)" },
  { col: "barcode", label: "Barcode" },
  { col: "variant_format", label: "Format" },
];

export function VariantGrid(props: VariantGridProps) {
  const { variants, edits, onEdits, canSku, canPrice, showSeries } = props;
  const [series, setSeries] = useState<string>("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fillCol, setFillCol] = useState<VariantColumn>(showSeries ? "category" : "variant_format");
  const [fillValue, setFillValue] = useState("");
  const [view, setView] = useState<"grid" | "cards">("grid");
  const [paste, setPaste] = useState<{ text: string; col: VariantColumn; result?: { next: VariantEdits; preflight: PastePreflight } } | null>(null);
  const [photosFor, setPhotosFor] = useState<string | null>(null);
  // Uploads finish later, so they must build on the edits at that moment.
  const latestEdits = useRef(edits);
  useEffect(() => {
    latestEdits.current = edits;
  }, [edits]);
  const dragId = useRef<string | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const ordered = useMemo(() => displayOrder(variants, edits), [variants, edits]);
  const visible = useMemo(
    () => ordered.filter((v) => !series || (edits[v.id]?.category ?? v.metafields.category ?? "") === (series === "Unassigned" ? "" : series)),
    [ordered, edits, series],
  );
  const filtered = !!series;
  const seriesOptions = FIELD_BY_ID.category.choices ?? [];
  const errorsByCell = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of props.errors) if (e.ownerId) m.set(`${e.ownerId}|${e.field}`, e.message);
    return m;
  }, [props.errors]);

  const editable = (col: VariantColumn) => (col === "sku" || col === "barcode" ? canSku : col === "price" ? canPrice : true);
  const value = (v: VariantRecord, col: VariantColumn) => edits[v.id]?.[col] ?? baselineValue(v, col);
  const setCell = (id: string, col: VariantColumn, val: string) => onEdits({ ...edits, [id]: { ...(edits[id] ?? {}), [col]: val } });
  const isDirty = (v: VariantRecord, col: VariantField) => col in (edits[v.id] ?? {}) && (edits[v.id]?.[col] ?? "") !== baselineValue(v, col);

  const mediaById = useMemo(() => new Map(props.media.map((m) => [m.id, m])), [props.media]);
  const photosOf = (v: VariantRecord, from: VariantEdits = edits) =>
    variantPhotoIds(from[v.id]?.variant_image ?? v.mediaId, from[v.id]?.gallery ?? v.metafields.gallery);
  const thumbOf = (v: VariantRecord) => {
    const main = photosOf(v)[0];
    return main === v.mediaId ? v.imageUrl : (mediaById.get(main)?.url ?? null);
  };
  const updatePhotos = (v: VariantRecord, update: (photos: string[]) => string[]) => {
    const now = latestEdits.current;
    const next = { ...now, [v.id]: { ...(now[v.id] ?? {}), ...photoFields(update(photosOf(v, now))) } };
    latestEdits.current = next;
    onEdits(next);
  };
  const photosVariant = variants.find((v) => v.id === photosFor);

  const reorder = (order: string[]) => onEdits(ranksFromOrder(order, edits));
  const currentOrder = ordered.map((v) => v.id);

  // Spreadsheet-style keyboard traversal: arrows move between rows, Enter moves down.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const r = Number(t.dataset.row);
    const c = t.dataset.col;
    if (Number.isNaN(r) || !c) return;
    let nr = r;
    if (e.key === "ArrowDown" || (e.key === "Enter" && t.tagName === "INPUT")) nr = r + 1;
    else if (e.key === "ArrowUp") nr = r - 1;
    else return;
    const next = tableRef.current?.querySelector<HTMLElement>(`[data-row="${nr}"][data-col="${c}"]`);
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const onPaste = (e: React.ClipboardEvent, rowIdx: number, col: VariantColumn) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text.includes("\t") && !text.includes("\n")) return;
    e.preventDefault();
    const ids = visible.slice(rowIdx).map((v) => v.id);
    setPaste({ text, col, result: preflightPaste(variants, edits, ids, col, text) });
  };

  const dirtyCount = Object.keys(edits).filter((id) => {
    const v = variants.find((x) => x.id === id);
    return v && (Object.keys(edits[id]) as VariantField[]).some((c) => isDirty(v, c));
  }).length;

  return (
    <div>
      <s-stack direction="inline" gap="base" alignItems="end">
        {showSeries && (
          <s-select label="Series" value={series} onChange={(e) => setSeries(e.currentTarget.value)}>
            <s-option value="">All series ({variants.length})</s-option>
            {seriesOptions.map((s) => (
              <s-option key={s} value={s}>
                {s}
              </s-option>
            ))}
            <s-option value="Unassigned">Unassigned</s-option>
          </s-select>
        )}
        <s-button variant="secondary" onClick={() => setSelected(new Set(visible.map((v) => v.id)))}>
          Select {filtered ? `all ${visible.length} in ${series}` : `all ${visible.length}`}
        </s-button>
        <s-button variant="tertiary" onClick={() => setSelected(new Set())} disabled={!selected.size || undefined}>
          Clear selection
        </s-button>
        <label>
          <span className="visually-hidden">Fill column</span>
          <select value={fillCol} onChange={(e) => setFillCol(e.currentTarget.value as VariantColumn)}>
            {COLS.filter((c) => editable(c.col) && (c.col !== "category" || showSeries)).map((c) => (
              <option key={c.col} value={c.col}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {FIELD_BY_ID[fillCol === "variant_format" ? "variant_format" : fillCol === "category" ? "category" : fillCol]?.choices ? (
          <select aria-label="Fill value" value={fillValue} onChange={(e) => setFillValue(e.currentTarget.value)}>
            <option value="">Choose…</option>
            {FIELD_BY_ID[fillCol].choices!.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        ) : (
          <input aria-label="Fill value" value={fillValue} onChange={(e) => setFillValue(e.currentTarget.value)} />
        )}
        <s-button onClick={() => onEdits(fillSelected(edits, [...selected], fillCol, fillValue))} disabled={!selected.size || undefined}>
          Fill {selected.size} selected
        </s-button>
        <s-button variant="tertiary" onClick={() => onEdits({})} disabled={!dirtyCount || undefined}>
          Undo variant changes ({dirtyCount})
        </s-button>
        <s-button variant="tertiary" onClick={() => setView(view === "grid" ? "cards" : "grid")}>
          {view === "grid" ? "Character cards" : "Grid"}
        </s-button>
      </s-stack>
      <p className="studio-muted">
        {variants.length} variants · {selected.size} selected · Paste a block copied from a spreadsheet into any cell to preview changes before applying.
        {filtered ? " Reordering is disabled while a series filter is on." : ""}
        {!props.rankProvisioned ? " Display order needs the custom.display_rank definition before it can be saved." : ""}
      </p>

      {view === "cards" ? (
        <div className="studio-cards" role="list" aria-label="Characters">
          {visible.map((v) => (
            <button
              type="button"
              key={v.id}
              role="listitem"
              className="studio-char-card"
              aria-pressed={selected.has(v.id)}
              data-soldout={!v.availableForSale}
              onClick={() => {
                const n = new Set(selected);
                if (n.has(v.id)) n.delete(v.id);
                else n.add(v.id);
                setSelected(n);
              }}
            >
              {thumbOf(v) ? <img src={thumbOf(v)!} alt="" width={64} height={64} /> : <span className="studio-thumb" aria-hidden="true">{v.title.slice(0, 1)}</span>}
              <div>{v.title}</div>
              <div className="studio-muted">{value(v, "category") || "No series"}</div>
              <div>{v.availableForSale ? "Available" : "Sold out"}</div>
              {photosOf(v).length > 1 && <div className="studio-muted">{photosOf(v).length} photos</div>}
              {!photosOf(v).length && <div className="studio-err">Missing thumbnail</div>}
            </button>
          ))}
        </div>
      ) : (
        <div className="studio-grid-wrap">
          <table className="studio-grid" ref={tableRef} onKeyDown={onKeyDown} aria-label="Variants" aria-rowcount={visible.length}>
            <thead>
              <tr>
                <th className="pin pin-0" scope="col">
                  <input
                    type="checkbox"
                    aria-label="Select all visible variants"
                    checked={visible.length > 0 && visible.every((v) => selected.has(v.id))}
                    onChange={(e) => setSelected(e.currentTarget.checked ? new Set(visible.map((v) => v.id)) : new Set())}
                  />
                </th>
                <th className="pin pin-1" scope="col">
                  Image
                </th>
                <th className="pin pin-2" scope="col">
                  Character
                </th>
                {COLS.filter((c) => c.col !== "category" || showSeries).map((c) => (
                  <th key={c.col} scope="col" className={c.col === "sku" ? "pin pin-3" : undefined}>
                    {c.label}
                  </th>
                ))}
                <th scope="col">Availability</th>
                <th scope="col">Inventory</th>
                <th scope="col">Photos</th>
                <th scope="col">Rank</th>
                <th scope="col">Order</th>
                <th scope="col">Issues</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((v, i) => {
                const rowErrors = [...errorsByCell.entries()].filter(([k]) => k.startsWith(`${v.id}|`)).map(([, m]) => m);
                const dup = props.duplicateRows.get(v.id);
                return (
                  <tr
                    key={v.id}
                    data-variant-id={v.id}
                    aria-selected={selected.has(v.id)}
                    draggable={!filtered}
                    onDragStart={() => (dragId.current = v.id)}
                    onDragOver={(e) => !filtered && e.preventDefault()}
                    onDrop={() => {
                      if (filtered || !dragId.current) return;
                      reorder(moveRowTo(currentOrder, dragId.current, currentOrder.indexOf(v.id)));
                      dragId.current = null;
                    }}
                    style={props.focusVariantId === v.id ? { outline: "2px solid var(--studio-accent)" } : undefined}
                  >
                    <td className="pin pin-0">
                      <input
                        type="checkbox"
                        aria-label={`Select ${v.title}`}
                        checked={selected.has(v.id)}
                        onChange={(e) => {
                          const n = new Set(selected);
                          if (e.currentTarget.checked) n.add(v.id);
                          else n.delete(v.id);
                          setSelected(n);
                        }}
                      />
                    </td>
                    <td className="pin pin-1">
                      {thumbOf(v) ? <img className="studio-thumb" src={thumbOf(v)!} alt="" /> : <span className="studio-thumb" aria-label={photosOf(v).length ? "Image (preview unavailable)" : "Missing thumbnail"}>{photosOf(v).length ? v.title.slice(0, 1) : "!"}</span>}
                    </td>
                    <th className="pin pin-2" scope="row">
                      {v.title}
                    </th>
                    {COLS.filter((c) => c.col !== "category" || showSeries).map((c) => {
                      const err = errorsByCell.get(`${v.id}|${c.col}`) ?? (c.col === "sku" ? dup : undefined);
                      const f = FIELD_BY_ID[c.col];
                      const cls = [c.col === "sku" ? "pin pin-3" : "", isDirty(v, c.col) ? "dirty" : "", err ? "error" : ""].join(" ").trim();
                      const common = {
                        "data-row": i,
                        "data-col": c.col,
                        "aria-label": `${c.label} for ${v.title}`,
                        "aria-invalid": err ? true : undefined,
                        disabled: !editable(c.col),
                        title: !editable(c.col) ? "You don't have permission to edit this column" : err,
                      };
                      return (
                        <td key={c.col} className={cls}>
                          {f.choices ? (
                            <select {...common} value={value(v, c.col)} onChange={(e) => setCell(v.id, c.col, e.currentTarget.value)}>
                              <option value="">—</option>
                              {f.choices.map((o) => (
                                <option key={o}>{o}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              {...common}
                              inputMode={c.col === "price" ? "decimal" : undefined}
                              value={value(v, c.col)}
                              onChange={(e) => setCell(v.id, c.col, e.currentTarget.value)}
                              onPaste={(e) => onPaste(e, i, c.col)}
                            />
                          )}
                        </td>
                      );
                    })}
                    <td>{v.availableForSale ? "Available" : <strong>Sold out</strong>}</td>
                    <td>
                      <span title="Inventory is read-only here. Adjust it in Shopify.">{v.inventoryQuantity ?? "—"}</span>
                    </td>
                    <td className={isDirty(v, "variant_image") || isDirty(v, "gallery") ? "dirty" : undefined}>
                      <button type="button" aria-label={`Photos for ${v.title}: ${photosOf(v).length}`} onClick={() => setPhotosFor(v.id)}>
                        {photosOf(v).length || "Add"}
                        {photosOf(v).length ? (photosOf(v).length === 1 ? " photo" : " photos") : " photos"}
                      </button>
                    </td>
                    <td>{value(v, "display_rank") || <span className="studio-muted">—</span>}</td>
                    <td>
                      <button type="button" aria-label={`Move ${v.title} up`} disabled={filtered || i === 0} onClick={() => reorder(moveRow(currentOrder, v.id, -1))}>
                        ↑
                      </button>
                      <button type="button" aria-label={`Move ${v.title} down`} disabled={filtered || i === visible.length - 1} onClick={() => reorder(moveRow(currentOrder, v.id, 1))}>
                        ↓
                      </button>
                    </td>
                    <td>{rowErrors.length || dup ? <span className="studio-err">{[...rowErrors, dup].filter(Boolean).join("; ")}</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {photosVariant && (
        <VariantPhotosDialog
          key={photosVariant.id}
          productId={props.productId}
          variant={photosVariant}
          photos={photosOf(photosVariant)}
          media={props.media}
          usedBy={new Map(variants.filter((v) => v.id !== photosVariant.id).flatMap((v) => photosOf(v).map((id) => [id, v.title] as const)))}
          canEdit={props.canPhotos}
          galleryProvisioned={props.galleryProvisioned}
          onChange={(update) => updatePhotos(photosVariant, update)}
          onMediaChanged={props.onMediaChanged}
          onClose={() => setPhotosFor(null)}
        />
      )}

      {paste?.result && (
        <dialog className="studio-dialog" open aria-labelledby="paste-title">
          <header>
            <strong id="paste-title">Paste preview</strong>
          </header>
          <div className="body">
            <p>
              {paste.result.preflight.changes.length} cell(s) will change across {new Set(paste.result.preflight.changes.map((c) => c.variantId)).size} variant(s).
              {paste.result.preflight.overflowRows ? ` ${paste.result.preflight.overflowRows} pasted row(s) had no matching variant and will be ignored.` : ""}
            </p>
            {paste.result.preflight.errors.length > 0 && (
              <s-banner tone="critical" heading="Fix these before saving">
                {paste.result.preflight.errors.map((e, i) => (
                  <div key={i}>
                    {e.rowLabel}: {e.message}
                  </div>
                ))}
              </s-banner>
            )}
            <table className="studio-diff">
              <thead>
                <tr>
                  <th>Variant</th>
                  <th>Field</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {paste.result.preflight.changes.map((c, i) => (
                  <tr key={i}>
                    <td>{c.variantTitle}</td>
                    <td>{c.column}</td>
                    <td>
                      <del>{c.before || "—"}</del>
                    </td>
                    <td>
                      <ins>{c.after || "—"}</ins>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer>
            <button type="button" onClick={() => setPaste(null)}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onEdits(paste.result!.next);
                setPaste(null);
              }}
            >
              Apply to grid (not saved yet)
            </button>
          </footer>
        </dialog>
      )}
    </div>
  );
}
