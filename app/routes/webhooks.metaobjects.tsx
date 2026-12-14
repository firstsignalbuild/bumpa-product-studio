import type { ActionFunctionArgs } from "react-router";
import { handleWebhook } from "../lib/server/webhookRoute.server";

// metaobjects/update for product_family, brand and division (inherited values)
export const action = async ({ request }: ActionFunctionArgs) => handleWebhook(request);
