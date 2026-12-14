// Resource route for media uploads and detaching. The browser calls it with
// fetch (App Bridge adds the session token in the embedded admin).

import type { ActionFunctionArgs } from "react-router";
import { getStudioContext } from "../lib/server/context.server";
import { attachUpload, detachMedia, stageUpload } from "../lib/server/media.server";

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const ctx = await getStudioContext(request);
  const productId = decodeURIComponent(params.id!);
  const body = await request.json();
  try {
    switch (body.intent) {
      case "stage":
        return Response.json({ ...(await stageUpload(ctx, productId, body.file)), demo: ctx.mode === "demo" });
      case "attach":
        return Response.json(await attachUpload(ctx, productId, { resourceUrl: body.resourceUrl, filename: body.filename, alt: body.alt ?? null, key: body.key }));
      case "detach":
        return Response.json(await detachMedia(ctx, productId, body.mediaId));
      default:
        return Response.json({ ok: false, error: "Unknown intent" }, { status: 400 });
    }
  } catch (e) {
    if (e instanceof Response) return Response.json({ ok: false, error: await e.text() }, { status: e.status });
    throw e;
  }
};
