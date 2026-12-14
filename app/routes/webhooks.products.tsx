import type { ActionFunctionArgs } from "react-router";
import { handleWebhook } from "../lib/server/webhookRoute.server";

// products/create, products/update, products/delete
export const action = async ({ request }: ActionFunctionArgs) => handleWebhook(request);
