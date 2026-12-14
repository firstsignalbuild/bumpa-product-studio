// FR-07 preview contract, Studio side. Opaque single-use codes bound to shop,
// product, variant, channel and user; five-minute expiry; exchanged
// server-to-server for a short-lived session. Codes are stored hashed.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Channel } from "./types";

export const PREVIEW_CODE_TTL_MS = 5 * 60 * 1000;
export const PREVIEW_SESSION_TTL_MS = 15 * 60 * 1000;

export interface PreviewBinding {
  shop: string;
  productId: string;
  variantId: string | null;
  channel: Channel;
  userId: string;
}

export interface StoredCode extends PreviewBinding {
  codeHash: string;
  expiresAt: number;
  usedAt: number | null;
  /** Draft payload snapshot id (unsaved edits are stored server-side, never in the URL). */
  payloadId: string;
}

export function newCode(): { code: string; hash: string } {
  const code = randomBytes(32).toString("base64url");
  return { code, hash: hashCode(code) };
}

export function hashCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

export type ExchangeFailure = "unknown" | "expired" | "replayed" | "wrong_shop" | "bad_signature" | "origin_not_allowed";

/** Pure exchange check; the caller marks the code used in the same DB transaction. */
export function checkExchange(stored: StoredCode | null, shop: string, now: number): { ok: true } | { ok: false; reason: ExchangeFailure } {
  if (!stored) return { ok: false, reason: "unknown" };
  if (stored.shop !== shop) return { ok: false, reason: "wrong_shop" };
  if (stored.usedAt !== null) return { ok: false, reason: "replayed" };
  if (now > stored.expiresAt) return { ok: false, reason: "expired" };
  return { ok: true };
}

/** Signed server-to-server requests (preview exchange and cache invalidation). */
export function signRequest(secret: string, method: string, path: string, body: string, timestamp: number, nonce: string): string {
  return createHmac("sha256", secret).update(`${method}\n${path}\n${timestamp}\n${nonce}\n${body}`).digest("hex");
}

export function verifySignedRequest(
  secret: string,
  req: { method: string; path: string; body: string; timestamp: number; nonce: string; signature: string },
  now: number,
  seenNonce: (nonce: string) => boolean,
  maxSkewMs = 5 * 60 * 1000,
): { ok: true } | { ok: false; reason: string } {
  if (Math.abs(now - req.timestamp) > maxSkewMs) return { ok: false, reason: "timestamp_out_of_window" };
  if (seenNonce(req.nonce)) return { ok: false, reason: "replayed_nonce" };
  const expected = signRequest(secret, req.method, req.path, req.body, req.timestamp, req.nonce);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(req.signature, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}

export function originAllowed(origin: string | null, allowlist: string[]): boolean {
  return !!origin && allowlist.includes(origin);
}

/** Headers for every preview response. */
export const PREVIEW_RESPONSE_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
};
