import { Contact } from "../domain/Contact.js";
import type { ContactRepository } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";

export interface ApproveAllSummary {
  approved: number;
  /** Drafts with style warnings, left as drafts for --review. */
  flagged: number;
  /** Drafts the repository refused (bad or taken address), left as drafts. */
  failed: number;
}

/**
 * Approves every draft as written, without prompts. A draft with warnings is not approved blindly: it stays a draft
 * for --review, as does one whose approval fails. Nothing is sent; --send stays a separate step.
 */
export class ApproveAllDrafts {
  constructor(
    private readonly contacts: ContactRepository,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<ApproveAllSummary> {
    const summary: ApproveAllSummary = { approved: 0, flagged: 0, failed: 0 };

    for (const draft of await this.contacts.findDrafts()) {
      if (draft.warnings.length > 0) {
        this.logger.warn("Draft kept for --review", { draftId: draft.id, reason: draft.warnings.join("; ") });
        summary.flagged++;
        continue;
      }
      try {
        const to = Contact.create({ email: draft.to }).email;
        await this.contacts.approveDraft(draft.id, { to, subject: draft.subject, body: draft.body }, this.now());
        this.logger.info("Draft approved", { draftId: draft.id, to });
        summary.approved++;
      } catch (error) {
        this.logger.warn("Draft not approved", { draftId: draft.id, error: error instanceof Error ? error.message : String(error) });
        summary.failed++;
      }
    }

    this.logger.info("Approve-all finished", { ...summary });
    return summary;
  }
}
