import { buildEmailPrompt, withRetryProblems } from "../domain/buildEmailPrompt.js";
import { checkEmailStyle } from "../domain/checkEmailStyle.js";
import { draftFingerprint } from "../domain/draftFingerprint.js";
import { judgeLearnedPhrase } from "../domain/learnedPhrase.js";
import { mentionsTimeZone } from "../domain/mentionsTimeZone.js";
import { parseProfile, type Profile } from "../domain/Profile.js";
import { remoteEligibility } from "../domain/remoteWork.js";
import { repeatSkip, type OutreachFact, type RepeatReason } from "../domain/repeatOutreach.js";
import type { ConstraintRepository } from "./ConstraintRepository.js";
import type { ContactRepository, Draft, StoredContact } from "./ContactRepository.js";
import type { EmailWriter, WrittenEmail } from "./EmailWriter.js";
import type { Logger } from "./Logger.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";
import type { ProfileSource } from "./ProfileSource.js";

export interface PrepareDraftsSummary {
  drafted: number;
  /** Unsent drafts written again because what they were written from changed (spec 017). */
  rewritten: number;
  /** Unsent drafts dropped because their contact has no qualifying post (spec 017). */
  cancelled: number;
  /** Unsent drafts kept without an AI call, because nothing they were written from changed. */
  unchanged: number;
  /** New and rewritten drafts that still break a style rule. */
  withWarnings: number;
  /** New contacts with no qualifying post. */
  withoutPost: number;
  /** Skipped because the mailbox or the company was already written to (spec 015). */
  skippedRepeat: number;
  /** Posts not sent to the AI: not a job offer, not remote by the rule, or judged not remote earlier. */
  blockedByRule: number;
  /** Posts the AI judged not remote. */
  notRemote: number;
  /** Blocking phrases learned and switched on. */
  phrasesAdded: number;
  inputTokens: number;
  outputTokens: number;
}

/** What `executeFor` did with its one post (spec 019). */
export type PrepareOneResult =
  | { kind: "drafted" }
  | { kind: "repeat"; reason: RepeatReason; otherContactId: number }
  | { kind: "rejected"; reason: string };

/** What one run works with. */
interface Run {
  profile: Profile;
  posts: Map<number, StoredPost>;
  /** The active blocking phrases, read again when one is learned. */
  phrases: string[];
  history: OutreachFact[];
  summary: PrepareDraftsSummary;
}

const emptySummary = (): PrepareDraftsSummary => ({
  drafted: 0,
  rewritten: 0,
  cancelled: 0,
  unchanged: 0,
  withWarnings: 0,
  withoutPost: 0,
  skippedRepeat: 0,
  blockedByRule: 0,
  notRemote: 0,
  phrasesAdded: 0,
  inputTokens: 0,
  outputTokens: 0,
});

/**
 * Has the AI write a first e-mail for every new contact, and write unsent drafts again when their inputs changed
 * (specs 009 and 017). Only remote job offers reach the AI. One draft at a time; an AI error stops the run, and the
 * next run continues where it stopped.
 */
export class PrepareDrafts {
  constructor(
    private readonly contacts: ContactRepository,
    private readonly posts: PostRepository,
    private readonly constraints: ConstraintRepository,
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
    const run = await this.newRun();
    // Taken before any draft is cancelled, so a contact that loses its draft waits for the next run.
    const fresh = await this.contacts.findAll("new");

    // Unsent drafts first: one that is cancelled stops counting against its company.
    for (const draft of await this.contacts.findDrafts()) {
      const stored = await this.contacts.findById(draft.contactId);
      if (stored) await this.attempt(run, stored, draft);
    }

    for (const stored of fresh) {
      // Before any post is read, so a skipped contact costs no tokens (spec 015).
      const skip = repeatSkip({ id: stored.id, email: stored.contact.email }, run.history, this.now(), this.sameCompanyDays);
      if (skip) {
        run.summary.skippedRepeat++;
        this.logger.info(`Skipped: ${skip.reason}`, {
          contactId: stored.id,
          otherContactId: skip.otherContactId,
          date: skip.at?.toISOString().slice(0, 10),
        });
        continue;
      }
      await this.attempt(run, stored);
    }

    this.logger.info("Drafts prepared", { ...run.summary });
    return run.summary;
  }

  /** Drafts one `new` contact's e-mail from the given post only, under the same rules as `execute` (spec 019). */
  async executeFor(contactId: number, postId: number): Promise<PrepareOneResult> {
    const stored = await this.contacts.findById(contactId);
    if (!stored) throw new Error(`No contact with id ${contactId}.`);
    const run = await this.newRun();
    const found = run.posts.get(postId);
    if (!found) throw new Error("Post not found.");

    const skip = repeatSkip({ id: stored.id, email: stored.contact.email }, run.history, this.now(), this.sameCompanyDays);
    if (skip) return { kind: "repeat", reason: skip.reason, otherContactId: skip.otherContactId };
    const reason = rejection(found, run.phrases);
    if (reason) return { kind: "rejected", reason };

    return this.forContact(run, contactId, async () =>
      (await this.writeFrom(run, stored, found)) ? { kind: "drafted" } : { kind: "rejected", reason: "judged not remote" },
    );
  }

  private async newRun(): Promise<Run> {
    return {
      profile: parseProfile(await this.profiles.load()),
      posts: new Map((await this.posts.findAllWithIds()).map((stored) => [stored.id, stored])),
      phrases: await this.constraints.findActivePhrases(),
      history: await this.contacts.findOutreachHistory(),
      summary: emptySummary(),
    };
  }

  /** Writes from the contact's first qualifying post. With none left, a draft is cancelled. */
  private async attempt(run: Run, stored: StoredContact, draft?: Draft): Promise<void> {
    await this.forContact(run, stored.id, async () => {
      for (const ref of stored.posts) {
        const found = run.posts.get(ref.id);
        if (!found) continue;
        // The table is checked before any AI call, to spend no tokens on a post it already rejects.
        const reason = rejection(found, run.phrases);
        if (reason) {
          run.summary.blockedByRule++;
          this.logger.info("Post not sent to the AI", { contactId: stored.id, postId: found.id, reason });
          continue;
        }
        if (await this.writeFrom(run, stored, found, draft)) return;
      }
      await this.giveUp(run, stored, draft);
    });
  }

  /** Says which contact failed, so a post the AI always refuses can be moved past instead of blocking every rerun. */
  private async forContact<T>(run: Run, contactId: number, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      this.logger.warn("Drafting stopped", { ...run.summary });
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Contact #${contactId}: ${message} Run \`pnpm start --mark ${contactId} skipped\` to move past it.`, {
        cause: error,
      });
    }
  }

  private async giveUp(run: Run, stored: StoredContact, draft?: Draft): Promise<void> {
    if (!draft) {
      run.summary.withoutPost++;
      this.logger.warn("Contact without a qualifying post, no draft", { contactId: stored.id, email: stored.contact.email });
      return;
    }
    await this.contacts.cancelDraft(draft.id, "no qualifying post", this.now());
    run.summary.cancelled++;
    const entry = run.history.find((fact) => fact.id === stored.id);
    if (entry) Object.assign(entry, { status: "new", hasOutbox: false });
    this.logger.info("Draft cancelled", { contactId: stored.id, draftId: draft.id });
  }

  /** False when the AI judges the post not remote; true when the contact's draft is settled. */
  private async writeFrom(run: Run, stored: StoredContact, found: StoredPost, draft?: Draft): Promise<boolean> {
    const { post } = found;
    const { profile, summary } = run;
    const mayMentionLocation = mentionsTimeZone(post.body);
    const language = post.language;
    const prompt = buildEmailPrompt({ postBody: post.body, authorName: post.authorName, language, profile, mayMentionLocation, resumePdf: this.resumePdf });
    const fingerprint = draftFingerprint(prompt, profile.signature);
    if (draft && draft.fingerprint === fingerprint) {
      summary.unchanged++;
      this.logger.debug("Draft unchanged", { contactId: stored.id, draftId: draft.id });
      return true;
    }

    this.logger.info("Drafting e-mail", {
      contactId: stored.id,
      author: post.authorName,
      postExternalId: post.externalId,
      language,
      mayMentionLocation,
    });
    const tokens = { input: 0, output: 0 };
    // Counted per call, so a run that stops still reports what it spent.
    const write = async (request: typeof prompt): Promise<WrittenEmail> => {
      const reply = await this.writer.write(request);
      tokens.input += reply.inputTokens;
      tokens.output += reply.outputTokens;
      summary.inputTokens += reply.inputTokens;
      summary.outputTokens += reply.outputTokens;
      return reply;
    };

    let email = await write(prompt);
    if (!email.fullyRemote) {
      await this.learn(run, stored.id, found, email.blockingPhrase);
      return false;
    }
    this.logger.debug("The AI's reading of the post", { contactId: stored.id, needs: email.needs.join("; "), matches: email.matches.join("; ") });

    const context = { language, mayMentionLocation, city: profile.city, country: profile.country };
    let problems = checkEmailStyle(email, context);
    let retried = false;
    if (problems.length > 0) {
      this.logger.info("Draft broke style rules, asking for a rewrite", { contactId: stored.id, problems: problems.join("; ") });
      retried = true;
      const second = await write(withRetryProblems(prompt, problems));
      // Only the new subject and body count; the first verdict on the post stands. An empty one is no e-mail.
      if (second.subject && second.body) email = second;
      problems = checkEmailStyle(email, context);
    }

    const content = { subject: email.subject, body: `${email.body}\n\n${profile.signature}` };
    const meta = { language, warnings: problems, fingerprint };
    if (draft) {
      await this.contacts.rewriteDraft(draft.id, content, meta);
      summary.rewritten++;
    } else {
      await this.contacts.createDraft(stored.id, { to: stored.contact.email, ...content }, meta, this.now());
      summary.drafted++;
      // It now waits for review, so a later contact at the same company or mailbox in this run is skipped.
      const entry = run.history.find((fact) => fact.id === stored.id);
      if (entry) Object.assign(entry, { status: "drafted", hasOutbox: true });
    }
    await this.posts.setAiRemote(found.id, true);
    found.aiRemote = true;

    if (problems.length > 0) summary.withWarnings++;
    this.logger.info(draft ? "Draft rewritten" : "Draft written", {
      contactId: stored.id,
      subject: email.subject,
      language,
      retried,
      inputTokens: tokens.input,
      outputTokens: tokens.output,
      warnings: problems.length,
    });
    return true;
  }

  /** Records the verdict, and the AI's phrase in the table, so the next such post needs no AI call. */
  private async learn(run: Run, contactId: number, found: StoredPost, raw: string): Promise<void> {
    await this.posts.setAiRemote(found.id, false);
    found.aiRemote = false;
    run.summary.notRemote++;
    this.logger.info("Post judged not remote", { contactId, postId: found.id, phrase: raw });

    const accepted = [...run.posts.values()].filter((stored) => stored.aiRemote === true).map((stored) => stored.post.body);
    const judged = judgeLearnedPhrase(raw, found.post.body, accepted);
    const result = await this.constraints.add({ ...judged, source: "ai", postId: found.id }, this.now());
    if (result === "exists") return;

    this.logger.info("Phrase added", { phrase: judged.phrase, active: judged.active, note: judged.note });
    if (!judged.active) return;
    run.summary.phrasesAdded++;
    run.phrases = await this.constraints.findActivePhrases();
  }
}

/** Why a post must not reach the AI, or null when it may. */
function rejection(stored: StoredPost, phrases: readonly string[]): string | null {
  // A post the rules no longer accept (a stricter rule, or a candidate's own post) must not get an e-mail.
  if (!stored.post.jobOffer.isJobOffer) return "not a job offer";
  const eligibility = remoteEligibility(stored.post.body, phrases);
  if (!eligibility.remote) return eligibility.reason;
  return stored.aiRemote === false ? "judged not remote earlier" : null;
}
