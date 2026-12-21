import { Contact } from "../domain/Contact.js";
import type { ContactRepository, Draft } from "./ContactRepository.js";
import type { DraftReviewer } from "./DraftReviewer.js";
import type { Logger } from "./Logger.js";

export interface ReviewSummary {
  approved: number;
  skipped: number;
  never: number;
  remaining: number;
}

/** Walks the user through every draft; nothing reaches the outbox without an approval (spec 009). */
export class ReviewDrafts {
  constructor(
    private readonly contacts: ContactRepository,
    private readonly reviewer: DraftReviewer,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Every draft, or only one contact's when given (spec 019). */
  async execute(contactId?: number): Promise<ReviewSummary> {
    const all = await this.contacts.findDrafts();
    const drafts = contactId === undefined ? all : all.filter((draft) => draft.contactId === contactId);
    const summary: ReviewSummary = { approved: 0, skipped: 0, never: 0, remaining: 0 };

    for (const [i, original] of drafts.entries()) {
      const position = { index: i + 1, total: drafts.length };
      if (!(await this.decide(original, position, summary))) {
        summary.remaining = drafts.length - i;
        break;
      }
    }

    this.logger.info("Review finished", { ...summary });
    return summary;
  }

  /** Asks until the draft is settled. Returns false when the user quits. */
  private async decide(original: Draft, position: { index: number; total: number }, summary: ReviewSummary): Promise<boolean> {
    let shown = original;
    let problem: string | undefined;

    for (;;) {
      const decision = await this.reviewer.review(shown, position, problem);
      switch (decision.kind) {
        case "quit":
          return false;
        case "skip":
          await this.contacts.dismissDraft(original.id, "skipped", this.now());
          summary.skipped++;
          return true;
        case "never":
          await this.contacts.dismissDraft(original.id, "do_not_contact", this.now());
          summary.never++;
          return true;
        case "approve":
          // Keep the user's edits on screen if the approval fails.
          shown = { ...shown, ...decision.content };
          try {
            const to = Contact.create({ email: decision.content.to }).email;
            await this.contacts.approveDraft(original.id, { ...decision.content, to }, this.now());
            summary.approved++;
            return true;
          } catch (error) {
            problem = error instanceof Error ? error.message : String(error);
          }
      }
    }
  }
}
