import { useEffect, useRef, useState } from "react";
import { MAX_GALLERY_PHOTOS } from "../lib/domain/photos";
import type { MediaItem, VariantRecord } from "../lib/domain/types";
import { moveRow } from "../lib/domain/variants";
import { uploadImage, type ImageUpload } from "./mediaUpload";

/**
 * Photos for one variant, in storefront order. The first is the main photo.
 * Choosing and ordering are unsaved edits until the editor's Save; uploads go
 * to the product's media straight away.
 */
export function VariantPhotosDialog(props: {
  productId: string;
  variant: VariantRecord;
  photos: string[];
  media: MediaItem[];
  /** Photo ID -> another variant that uses it. */
  usedBy: Map<string, string>;
  canEdit: boolean;
  galleryProvisioned: boolean;
  onChange: (update: (photos: string[]) => string[]) => void;
  onMediaChanged: () => void;
  onClose: () => void;
}) {
  const { variant, photos, media, usedBy, onChange } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [hideUsed, setHideUsed] = useState(true);
  const [progress, setProgress] = useState<string | null>(null);
  const [failed, setFailed] = useState<(ImageUpload & { error: string })[]>([]);
  useEffect(() => ref.current?.showModal(), []);

  const busy = progress !== null;
  const byId = new Map(media.map((m) => [m.id, m]));
  const single = !props.galleryProvisioned;
  const full = photos.length > MAX_GALLERY_PHOTOS;
  const available = media.filter((m) => m.mediaContentType === "IMAGE" && m.status !== "FAILED" && !photos.includes(m.id));
  const shown = available.filter((m) => !hideUsed || !usedBy.has(m.id));
  // Without the gallery field a variant can only hold its main photo, so a new pick replaces it.
  const add = (ids: string[]) => onChange((current) => (single ? ids.slice(-1) : [...current, ...ids.filter((id) => !current.includes(id))]));

  const upload = async (files: ImageUpload[]) => {
    const problems: (ImageUpload & { error: string })[] = [];
    const added: string[] = [];
    for (const [i, f] of files.entries()) {
      setProgress(`Uploading ${i + 1} of ${files.length}…`);
      const r = await uploadImage(props.productId, f);
      if (r.ok && r.fileId) added.push(r.fileId);
      else problems.push({ ...f, resourceUrl: r.resourceUrl, error: r.error ?? "Upload failed" });
    }
    if (added.length) {
      add(added);
      props.onMediaChanged();
    }
    setFailed(problems);
    setProgress(null);
  };

  const label = (id: string) => byId.get(id)?.alt || "Photo";
  const picture = (id: string) => {
    const m = byId.get(id);
    if (m?.url) return <img src={m.url} alt={m.alt ?? ""} loading="lazy" />;
    return <span className="studio-photo-blank">{!m ? "No longer on this product" : m.status === "READY" ? "No preview" : "Processing"}</span>;
  };

  return (
    <dialog className="studio-dialog studio-photos" ref={ref} aria-labelledby="photos-title" onCancel={(e) => busy && e.preventDefault()} onClose={props.onClose}>
      <header>
        <strong id="photos-title">Photos for {variant.title}</strong>
        <span className="studio-muted">{photos.length === 1 ? "1 photo" : `${photos.length} photos`}</span>
      </header>
      <div className="body">
        {single && (
          <s-banner tone="warning" heading="One photo per variant for now">
            Extra photos need the custom.gallery definition in Shopify. Until it exists, choosing a photo replaces the main one.
          </s-banner>
        )}
        {photos.length ? (
          <ol className="studio-photo-list" aria-label="Photos in storefront order">
            {photos.map((id, i) => (
              <li key={id}>
                {picture(id)}
                <div>{i === 0 ? <strong>Main photo</strong> : `Photo ${i + 1}`}</div>
                {props.canEdit && (
                  <div className="studio-photo-actions">
                    <button type="button" aria-label={`Move photo ${i + 1} earlier`} disabled={busy || single || i === 0} onClick={() => onChange((c) => moveRow(c, id, -1))}>
                      ←
                    </button>
                    <button type="button" aria-label={`Move photo ${i + 1} later`} disabled={busy || single || i === photos.length - 1} onClick={() => onChange((c) => moveRow(c, id, 1))}>
                      →
                    </button>
                    {i > 0 && (
                      <button type="button" disabled={busy || single} onClick={() => onChange((c) => [id, ...c.filter((x) => x !== id)])}>
                        Make main
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove photo ${i + 1}`}
                      disabled={busy || photos.length === 1 || (single && i === 0)}
                      title={photos.length === 1 ? "A variant keeps at least one photo. Add another before removing this one." : undefined}
                      onClick={() => onChange((c) => c.filter((x) => x !== id))}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className="studio-err">No photos yet. Add at least one.</p>
        )}

        {props.canEdit && (
          <>
            <h3>Upload photos</h3>
            <input
              type="file"
              multiple={!single}
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-label={`Upload photos for ${variant.title}`}
              disabled={busy || full}
              onChange={(e) => {
                const files = [...(e.currentTarget.files ?? [])].map((file) => ({ file, alt: null, key: crypto.randomUUID() }));
                e.currentTarget.value = "";
                if (files.length) void upload(files);
              }}
            />
            <p className="studio-muted">Uploads join the product&apos;s images right away. Add alt text on the Media tab.</p>
            {progress && <p role="status">{progress}</p>}
            {failed.length > 0 && (
              <div role="alert" className="studio-err">
                {failed.map((f) => (
                  <div key={f.key}>
                    {f.file.name}: {f.error}
                  </div>
                ))}
                <button type="button" disabled={busy} onClick={() => upload(failed)}>
                  Retry {failed.length} failed
                </button>
              </div>
            )}

            <h3>Choose from this product&apos;s images</h3>
            <label>
              <input type="checkbox" checked={hideUsed} onChange={(e) => setHideUsed(e.currentTarget.checked)} /> Hide images other variants use ({available.filter((m) => usedBy.has(m.id)).length})
            </label>
            {shown.length ? (
              <div className="studio-photo-list">
                {shown.map((m) => (
                  <button key={m.id} type="button" className="studio-photo-pick" disabled={busy || full} aria-label={`Add ${label(m.id)}${usedBy.has(m.id) ? `, used by ${usedBy.get(m.id)}` : ""}`} onClick={() => add([m.id])}>
                    {picture(m.id)}
                    {usedBy.has(m.id) && <span className="studio-muted">{usedBy.get(m.id)}</span>}
                  </button>
                ))}
              </div>
            ) : (
              <p className="studio-muted">No other images to choose from.</p>
            )}
            {full && <p className="studio-muted">This variant has the most photos Shopify allows.</p>}
          </>
        )}
      </div>
      <footer>
        <span className="studio-muted">{props.canEdit ? "Not saved until you use Review and save." : "You can view these photos but not change them."}</span>
        <button type="button" disabled={busy} onClick={() => ref.current?.close()}>
          Done
        </button>
      </footer>
    </dialog>
  );
}
