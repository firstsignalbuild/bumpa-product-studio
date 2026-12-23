// Browser side of media uploads, shared by the Media tab and the variant photo editor.

export interface MediaCallResult {
  ok: boolean;
  error?: string;
  status?: string;
  demo?: boolean;
  fileId?: string;
  target?: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] };
}

export async function mediaCall(productId: string, body: Record<string, unknown>): Promise<MediaCallResult> {
  try {
    const res = await fetch(`/app/products/${encodeURIComponent(productId)}/media`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await res.json();
  } catch {
    return { ok: false, error: "The connection dropped. Retry; nothing will be created twice." };
  }
}

export interface ImageUpload {
  file: File;
  alt: string | null;
  /** Idempotency key. Reuse it when retrying the same file. */
  key: string;
  /** Set when an earlier attempt already sent the bytes to Shopify. */
  resourceUrl?: string;
}

/** Stage, send the bytes straight to Shopify, then create the file and attach it to the product. */
export async function uploadImage(productId: string, { file, alt, key, resourceUrl }: ImageUpload): Promise<{ ok: boolean; error?: string; fileId?: string; resourceUrl?: string }> {
  if (!resourceUrl) {
    const staged = await mediaCall(productId, { intent: "stage", file: { filename: file.name, mimeType: file.type, fileSize: file.size } });
    if (!staged.ok || !staged.target) return { ok: false, error: staged.error ?? "Could not start the upload" };
    if (!staged.demo) {
      const form = new FormData();
      for (const p of staged.target.parameters) form.append(p.name, p.value);
      form.append("file", file);
      const up = await fetch(staged.target.url, { method: "POST", body: form }).catch(() => null);
      if (!up || !up.ok) return { ok: false, error: "The upload to Shopify failed. Retry." };
    }
    resourceUrl = staged.target.resourceUrl;
  }
  const r = await mediaCall(productId, { intent: "attach", resourceUrl, filename: file.name, alt, key });
  // A file Shopify could not process needs a fresh upload; anything else retries the same step.
  const reupload = /could not process/i.test(r.error ?? "");
  return { ok: r.ok, error: r.error, fileId: r.fileId, resourceUrl: reupload ? undefined : resourceUrl };
}
