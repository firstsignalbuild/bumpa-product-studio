// Executes WriteSteps as separate commits with per-step status, bounded
// retries for throttling/transient errors, verification of uncertain
// outcomes, and targeted retry of unresolved steps (A11).

import type { WriteStep } from "./writePlan";

export interface GraphQLResult {
  data?: Record<string, unknown> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

export interface AdminClient {
  request(query: string, variables?: Record<string, unknown>): Promise<GraphQLResult>;
}

export class TransportError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
  ) {
    super(message);
  }
}

export type StepStatus = "pending" | "saved" | "failed" | "conflicted" | "skipped" | "uncertain";

export interface StepResult {
  stepId: string;
  status: StepStatus;
  attempts: number;
  message?: string;
  userErrors?: { field?: string[] | null; message: string; code?: string }[];
}

export interface ExecuteOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Re-read and decide whether an uncertain step actually committed. */
  verify?: (step: WriteStep) => Promise<boolean>;
  /** Re-check the initiating user's privileges before each deferred step. */
  authorize?: (step: WriteStep) => Promise<boolean>;
  /** Cooperative cancellation for bulk jobs. */
  isCancelled?: () => boolean;
  onStep?: (r: StepResult) => void | Promise<void>;
}

const PAYLOAD_KEY: Record<WriteStep["kind"], string> = {
  productUpdate: "productUpdate",
  metafieldsSet: "metafieldsSet",
  metafieldsDelete: "metafieldsDelete",
  variantsBulkUpdate: "productVariantsBulkUpdate",
};

function isThrottled(r: GraphQLResult): boolean {
  return !!r.errors?.some((e) => e.extensions?.code === "THROTTLED" || /throttled/i.test(e.message));
}

function isTransientStatus(status: number | null): boolean {
  return status === null || status === 429 || status >= 500;
}

export function backoffMs(attempt: number, base: number, random: () => number): number {
  const cap = base * 2 ** (attempt - 1);
  return Math.round(cap / 2 + random() * (cap / 2));
}

export async function executeStep(client: AdminClient, step: WriteStep, opts: ExecuteOptions = {}): Promise<StepResult> {
  const max = opts.maxAttempts ?? 4;
  const base = opts.baseDelayMs ?? 500;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;
  let attempt = 0;
  while (attempt < max) {
    attempt++;
    if (opts.authorize && !(await opts.authorize(step))) {
      return { stepId: step.id, status: "skipped", attempts: attempt, message: "Permission was revoked; step not attempted" };
    }
    let res: GraphQLResult;
    try {
      res = await client.request(step.query, step.variables);
    } catch (e) {
      const status = e instanceof TransportError ? e.status : null;
      if (!isTransientStatus(status)) return { stepId: step.id, status: "failed", attempts: attempt, message: (e as Error).message };
      // Outcome unknown: re-read before retrying so we never double-commit.
      if (opts.verify) {
        const committed = await opts.verify(step).catch(() => null);
        if (committed === true) return { stepId: step.id, status: "saved", attempts: attempt, message: "Confirmed by re-read after a lost response" };
        if (committed === null) {
          if (attempt >= max) return { stepId: step.id, status: "uncertain", attempts: attempt, message: "Could not confirm outcome" };
        }
      }
      if (attempt >= max) return { stepId: step.id, status: "failed", attempts: attempt, message: (e as Error).message };
      await sleep(backoffMs(attempt, base, random));
      continue;
    }
    if (isThrottled(res)) {
      if (attempt >= max) return { stepId: step.id, status: "failed", attempts: attempt, message: "Shopify kept throttling this request" };
      await sleep(backoffMs(attempt, base, random));
      continue;
    }
    if (res.errors?.length) {
      // GraphQL errors on HTTP 200 (e.g. access denied, invalid query) are not retried unchanged.
      return { stepId: step.id, status: "failed", attempts: attempt, message: res.errors.map((e) => e.message).join("; ") };
    }
    const payload = (res.data?.[PAYLOAD_KEY[step.kind]] ?? null) as { userErrors?: StepResult["userErrors"] } | null;
    const userErrors = payload?.userErrors ?? [];
    if (userErrors.length) {
      const stale = userErrors.some((u) => u.code === "STALE_OBJECT" || u.code === "INVALID_COMPARE_DIGEST");
      return { stepId: step.id, status: stale ? "conflicted" : "failed", attempts: attempt, userErrors, message: userErrors.map((u) => u.message).join("; ") };
    }
    return { stepId: step.id, status: "saved", attempts: attempt };
  }
  return { stepId: step.id, status: "failed", attempts: attempt };
}

export interface RunSummary {
  results: StepResult[];
  counts: Record<"saved" | "failed" | "skipped" | "conflicted" | "uncertain" | "cancelled", number>;
}

/**
 * Run steps in order. Steps are independent commits; a failure does not roll
 * back earlier steps and does not stop later independent steps. Already-saved
 * step ids in `alreadySaved` are skipped so a retry only touches unresolved work.
 */
export async function runSteps(client: AdminClient, steps: WriteStep[], opts: ExecuteOptions & { alreadySaved?: Set<string> } = {}): Promise<RunSummary> {
  const results: StepResult[] = [];
  const counts = { saved: 0, failed: 0, skipped: 0, conflicted: 0, uncertain: 0, cancelled: 0 };
  for (const step of steps) {
    if (opts.alreadySaved?.has(step.id)) continue;
    if (opts.isCancelled?.()) {
      counts.cancelled++;
      results.push({ stepId: step.id, status: "skipped", attempts: 0, message: "Cancelled before start" });
      continue;
    }
    const r = await executeStep(client, step, opts);
    results.push(r);
    if (r.status === "pending") continue;
    counts[r.status === "skipped" ? "skipped" : r.status]++;
    await opts.onStep?.(r);
  }
  return { results, counts };
}
