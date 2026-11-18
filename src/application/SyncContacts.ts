import { Contact } from "../domain/Contact.js";
import { extractEmails } from "../domain/extractEmails.js";
import type { ContactRepository } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";
import type { PostRepository } from "./PostRepository.js";

export interface SyncContactsSummary {
  offers: number;
  withoutAddress: number;
  created: number;
  linked: number;
  known: number;
}

/** Use case: one contact per e-mail address found in the saved job offers (spec 008). */
export class SyncContacts {
  constructor(
    private readonly posts: PostRepository,
    private readonly contacts: ContactRepository,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<SyncContactsSummary> {
    const summary: SyncContactsSummary = { offers: 0, withoutAddress: 0, created: 0, linked: 0, known: 0 };

    for (const { id, post } of await this.posts.findAllWithIds()) {
      if (!post.jobOffer.isJobOffer) continue;
      summary.offers++;

      const [email] = extractEmails(post.body);
      if (!email) {
        summary.withoutAddress++;
        this.logger.debug("Job offer without an e-mail address", { postId: id, author: post.authorName });
        continue;
      }

      const result = await this.contacts.link(Contact.create({ email, name: post.authorName }), id, this.now());
      summary[result]++;
    }

    this.logger.info("Contacts synced", { ...summary });
    return summary;
  }
}
