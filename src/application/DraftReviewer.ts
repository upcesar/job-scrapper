import type { Draft, DraftContent } from "./ContactRepository.js";

export type ReviewDecision =
  | { kind: "approve"; content: DraftContent }
  | { kind: "skip" }
  | { kind: "never" }
  | { kind: "quit" };

/** Port: shows one draft to the user and returns their decision (spec 009). */
export interface DraftReviewer {
  /** `problem` is why the last approval of this draft failed, shown so the user can fix it. */
  review(draft: Draft, position: { index: number; total: number }, problem?: string): Promise<ReviewDecision>;
}
