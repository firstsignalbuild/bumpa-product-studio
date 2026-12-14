import prisma from "../../db.server";
import type { StudioContext } from "./context.server";

const SECRET_PATTERN = /(token|secret|password|authorization|evidence)/i;

/** Redact secrets and internal evidence before anything reaches the audit log. */
export function redact(detail: unknown): unknown {
  if (Array.isArray(detail)) return detail.map(redact);
  if (detail && typeof detail === "object") {
    return Object.fromEntries(Object.entries(detail).map(([k, v]) => [k, SECRET_PATTERN.test(k) ? "[redacted]" : redact(v)]));
  }
  return detail;
}

export async function audit(
  ctx: Pick<StudioContext, "shop" | "userId" | "correlationId">,
  entry: { resource: string; action: string; changedKeys?: string[]; result: string; detail?: unknown },
) {
  await prisma.auditLog.create({
    data: {
      shop: ctx.shop,
      actor: ctx.userId,
      resource: entry.resource,
      action: entry.action,
      changedKeys: entry.changedKeys ?? [],
      result: entry.result,
      correlationId: ctx.correlationId,
      detail: entry.detail === undefined ? undefined : (redact(entry.detail) as object),
    },
  });
}
