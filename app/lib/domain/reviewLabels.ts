import type { ReviewState } from "./types";

export const REVIEW_LABELS: Record<ReviewState, string> = {
  incomplete: "Incomplete",
  ready_for_review: "Ready for review",
  in_review: "In review",
  approved: "Approved",
  changes_requested: "Changes requested",
};
