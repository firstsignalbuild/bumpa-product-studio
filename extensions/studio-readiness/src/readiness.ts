// Shared client for the app's /api/readiness endpoint. Relative URLs resolve
// against the app URL; the session token proves who is asking, and the server
// applies the same Studio roles as the app (wholesale is omitted without access).

export interface ChannelSummary {
  channel: "dtc" | "wholesale";
  score: number;
  eligible: boolean;
  blockers: number;
  review: string;
}
export interface ReadinessResponse {
  productId: string;
  variantId: string | null;
  shopifyStatus: string;
  channels: ChannelSummary[];
  topIssues: { label: string; blocker: boolean; tab: string }[];
  variantIssues: string[];
  checkedAt: string;
  appPath: string;
}

export async function fetchReadiness(productId: string, variantId?: string | null): Promise<ReadinessResponse | { error: string; message?: string }> {
  const token = await shopify.auth.idToken();
  const q = new URLSearchParams({ productId });
  if (variantId) q.set("variantId", variantId);
  const res = await fetch(`/api/readiness?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    try {
      return await res.json();
    } catch {
      return { error: `http_${res.status}` };
    }
  }
  return res.json();
}

export const CHANNEL_LABEL = { dtc: "Online store", wholesale: "Wholesale" } as const;
