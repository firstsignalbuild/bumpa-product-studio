import { intakeWebhook } from "./webhooks.server";

/** Shared webhook action: verify HMAC on the raw body (authenticate.webhook), then dedupe and enqueue. */
export async function handleWebhook(request: Request): Promise<Response> {
  const { authenticate } = await import("../../shopify.server");
  // Throws a 401 Response if the signature does not verify.
  const ctx = await authenticate.webhook(request);
  const meta = ctx as unknown as { webhookId: string; eventId?: string; triggeredAt?: string };
  await intakeWebhook({
    shop: ctx.shop,
    topic: ctx.topic,
    webhookId: meta.webhookId,
    eventId: meta.eventId,
    triggeredAt: meta.triggeredAt,
    payload: (ctx.payload ?? {}) as Record<string, unknown>,
  });
  // Acknowledge fast; the worker refetches current state from Shopify.
  return new Response(null, { status: 200 });
}
