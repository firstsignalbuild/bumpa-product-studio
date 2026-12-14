import type { ActionFunctionArgs } from "react-router";
import { handleWebhook } from "../lib/server/webhookRoute.server";

export const action = async ({ request }: ActionFunctionArgs) => handleWebhook(request);
