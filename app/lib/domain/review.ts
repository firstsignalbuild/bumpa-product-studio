// Section 6 review workflow. Approval is bound to a digest of the relevant
// content; any change to that content invalidates approval. Review never
// publishes or unpublishes anything.

import { createHash } from "node:crypto";
import { FIELDS } from "./fields";
import type { Readiness } from "./readiness";
import type { Channel, ProductRecord, ReviewState } from "./types";

export interface ReviewRecord {
  channel: Channel;
  state: ReviewState;
  digest: string | null;
  rulesVersion: string | null;
  submittedBy: string | null;
  decidedBy: string | null;
  reason: string | null;
}

/**
 * Digest of review-relevant content. Inventory quantity and availability are
 * excluded so routine stock changes don't invalidate approval.
 */
export function contentDigest(p: ProductRecord, channel: Channel, extra: Record<string, unknown> = {}): string {
  const publicKeys = FIELDS.filter((f) => f.source.kind === "metafield" && (channel === "wholesale" || f.tab !== "wholesale")).map(
    (f) => (f.source as { key: string }).key,
  );
  const payload = {
    channel,
    title: p.title,
    descriptionHtml: p.descriptionHtml,
    vendor: p.vendor,
    productType: p.productType,
    seo: [p.seoTitle, p.seoDescription],
    category: p.category,
    media: p.media.map((m) => [m.id, m.alt, m.status]),
    metafields: Object.fromEntries(publicKeys.map((k) => [k, p.metafields[k] ?? null])),
    variants: [...p.variants]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((v) => [v.id, v.title, v.sku, v.barcodes, v.price, v.compareAtPrice, v.mediaId, v.metafields]),
    extra,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export class ReviewError extends Error {
  status = 409;
}

export function submit(rec: ReviewRecord, readiness: Readiness, digest: string, actor: string): ReviewRecord {
  if (!["incomplete", "changes_requested", "ready_for_review"].includes(rec.state) && !(rec.state === "approved" && rec.digest !== digest)) {
    throw new ReviewError(`Cannot submit from state ${rec.state}`);
  }
  if (!readiness.eligible) {
    const why = readiness.blockers.length ? `${readiness.blockers.length} blocker(s)` : `score ${readiness.display} is below 90%`;
    throw new ReviewError(`Not eligible for review: ${why}`);
  }
  return { ...rec, state: "in_review", digest, rulesVersion: readiness.rulesVersion, submittedBy: actor, decidedBy: null, reason: null };
}

/** Approval of a stale revision fails (A08). Readiness is rechecked at decision time. */
export function decide(
  rec: ReviewRecord,
  decision: "approve" | "request_changes",
  currentDigest: string,
  readiness: Readiness,
  actor: string,
  reason: string | null,
): ReviewRecord {
  if (rec.state !== "in_review") throw new ReviewError(`Nothing to review in state ${rec.state}`);
  if (decision === "request_changes") {
    if (!reason?.trim()) throw new ReviewError("A reason is required when requesting changes");
    return { ...rec, state: "changes_requested", decidedBy: actor, reason };
  }
  if (rec.digest !== currentDigest) throw new ReviewError("The product changed after it was submitted. It has been returned for reassessment.");
  if (!readiness.eligible) throw new ReviewError("The product no longer passes readiness checks");
  return { ...rec, state: "approved", decidedBy: actor, reason: reason ?? null };
}

/** Called after any change (Studio save or native webhook). */
export function reassess(rec: ReviewRecord, currentDigest: string, readiness: Readiness): ReviewRecord {
  if ((rec.state === "approved" || rec.state === "in_review") && rec.digest !== currentDigest) {
    return { ...rec, state: readiness.eligible ? "ready_for_review" : "incomplete", reason: "Content changed after submission" };
  }
  if (rec.state === "incomplete" && readiness.eligible) return { ...rec, state: "ready_for_review" };
  if (rec.state === "ready_for_review" && !readiness.eligible) return { ...rec, state: "incomplete" };
  return rec;
}

export { REVIEW_LABELS } from "./reviewLabels";
