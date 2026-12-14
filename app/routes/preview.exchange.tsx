// Server-to-server preview code exchange for the Next.js storefront.
// Not reachable from the embedded app session; authenticated by HMAC signature.

import type { ActionFunctionArgs } from "react-router";
import { exchangePreviewCode } from "../lib/server/preview.server";
import { PREVIEW_RESPONSE_HEADERS } from "../lib/domain/preview";

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const body = await request.text();
  const res = await exchangePreviewCode({
    body,
    path: new URL(request.url).pathname,
    timestamp: Number(request.headers.get("x-studio-timestamp")),
    nonce: request.headers.get("x-studio-nonce") ?? "",
    signature: request.headers.get("x-studio-signature") ?? "",
  });
  return Response.json(res.body, { status: res.status, headers: PREVIEW_RESPONSE_HEADERS });
};

export const loader = () => new Response(null, { status: 405 });
