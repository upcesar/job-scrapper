import { buildEmailPrompt, withRetryProblems } from "../domain/buildEmailPrompt.js";
import { checkEmailStyle } from "../domain/checkEmailStyle.js";
import { mentionsTimeZone } from "../domain/mentionsTimeZone.js";
import type { Post } from "../domain/Post.js";
import { parseProfile, type Profile } from "../domain/Profile.js";
import { repeatSkip } from "../domain/repeatOutreach.js";
import type { ContactRepository, StoredContact } from "./ContactRepository.js";
import type { EmailWriter } from "./EmailWriter.js";
import type { Logger } from "./Logger.js";
import type { PostRepository } from "./PostRepository.js";
import type { ProfileSource } from "./ProfileSource.js";

export interface PrepareDraftsSummary {
  drafted: number;
  withWarnings: number;
  withoutPost: number;
  /** Skipped because the mailbox or the company was already written to (spec 015). */
  skippedRepeat: number;
  inputTokens: number;
  outputTokens: number;
}

/**
 * Has the AI write a first e-mail for every new contact (spec 009). One draft at a time;
 * an AI error stops the run, and the next run continues with the contacts still new.
 */
export class PrepareDrafts {
  constructor(
    private readonly contacts: ContactRepository,
    private readonly posts: PostRepository,
    private readonly profiles: ProfileSource,
    private readonly writer: EmailWriter,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
    /** The resume PDF, base64-encoded; the AI takes its facts about the user from it. */
    private readonly resumePdf?: string,
    /** Days a company is left alone after an e-mail; 0 turns the company checks off (spec 015). */
    private readonly sameCompanyDays = 30,
  ) {}

  async execute(): Promise<PrepareDraftsSummary> {
    const profile = parseProfile(await this.profiles.load());
    const postsById = new Map((await this.posts.findAllWithIds()).map((stored) => [stored.id, stored.post]));
    const summary: PrepareDraftsSummary = { drafted: 0, withWarnings: 0, withoutPost: 0, skippedRepeat: 0, inputTokens: 0, outputTokens: 0 };
    const history = await this.contacts.findOutreachHistory();

    for (const stored of await this.contacts.findAll("new")) {
      // Before the post is read, so a skipped contact costs no tokens (spec 015).
      const skip = repeatSkip({ id: stored.id, email: stored.contact.email }, history, this.now(), this.sameCompanyDays);
      if (skip) {
        summary.skippedRepeat++;
        this.logger.info(`Skipped: ${skip.reason}`, {
          contactId: stored.id,
          otherContactId: skip.otherContactId,
          date: skip.at?.toISOString().slice(0, 10),
        });
        continue;
      }

      // A post the rule no longer accepts (a stricter rule, or a candidate's own post) must not get an e-mail.
      const post = stored.posts.map((ref) => postsById.get(ref.id)).find((found) => found?.jobOffer.isJobOffer);
      if (!post) {
        summary.withoutPost++;
        this.logger.warn("Contact without a job-offer post, no draft", { contactId: stored.id, email: stored.contact.email });
        continue;
      }
      try {
        await this.draft(stored, post, profile, summary);
        // It now waits for review, so a later contact at the same company or mailbox in this run is skipped.
        const entry = history.find((fact) => fact.id === stored.id);
        if (entry) Object.assign(entry, { status: "drafted", hasOutbox: true });
      } catch (error) {
        // Say which contact failed, so a post the AI always refuses can be moved past instead of blocking every rerun.
        this.logger.warn("Drafting stopped", { ...summary });
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Contact #${stored.id}: ${message} Run \`pnpm start --mark ${stored.id} skipped\` to move past it.`, {
          cause: error,
        });
      }
    }

    this.logger.info("Drafts prepared", { ...summary });
    return summary;
  }

  private async draft(stored: StoredContact, post: Post, profile: Profile, summary: PrepareDraftsSummary): Promise<void> {
    const mayMentionLocation = mentionsTimeZone(post.body);
    const language = post.language;
    const prompt = buildEmailPrompt({ postBody: post.body, authorName: post.authorName, language, profile, mayMentionLocation, resumePdf: this.resumePdf });
    const context = { language, mayMentionLocation, city: profile.city, country: profile.country };

    this.logger.info("Drafting e-mail", {
      contactId: stored.id,
      author: post.authorName,
      postExternalId: post.externalId,
      language,
      mayMentionLocation,
    });
    let email = await this.writer.write(prompt);
    let tokens = { input: email.inputTokens, output: email.outputTokens };
    let problems = checkEmailStyle(email, context);
    let retried = false;
    if (problems.length > 0) {
      this.logger.info("Draft broke style rules, asking for a rewrite", { contactId: stored.id, problems: problems.join("; ") });
      retried = true;
      email = await this.writer.write(withRetryProblems(prompt, problems));
      tokens = { input: tokens.input + email.inputTokens, output: tokens.output + email.outputTokens };
      problems = checkEmailStyle(email, context);
    }

    await this.contacts.createDraft(
      stored.id,
      { to: stored.contact.email, subject: email.subject, body: `${email.body}\n\n${profile.signature}` },
      { language, warnings: problems },
      this.now(),
    );

    summary.drafted++;
    if (problems.length > 0) summary.withWarnings++;
    summary.inputTokens += tokens.input;
    summary.outputTokens += tokens.output;
    this.logger.info("Draft written", {
      contactId: stored.id,
      subject: email.subject,
      language,
      retried,
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      warnings: problems.length,
    });
  }
}
