import { Contact } from "../domain/Contact.js";
import { extractEmails } from "../domain/extractEmails.js";
import { remoteEligibility } from "../domain/remoteWork.js";
import type { ConstraintRepository } from "./ConstraintRepository.js";
import type { ContactRepository } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";
import type { PostPage } from "./PostPage.js";
import type { PostRepository } from "./PostRepository.js";
import type { PrepareDrafts } from "./PrepareDrafts.js";
import type { SendSummary } from "./SendOutbox.js";

export type ApplyOutcome =
  | { kind: "sent" }
  /** A rule or the user's choice ended the run. */
  | { kind: "stopped"; reason: string }
  | { kind: "failed"; reason: string };

interface Deps {
  page: PostPage;
  posts: PostRepository;
  contacts: ContactRepository;
  constraints: ConstraintRepository;
  drafter: Pick<PrepareDrafts, "executeFor">;
  /** Shows this contact's draft for approval. */
  review: (contactId: number) => Promise<void>;
  /** Sends this contact's due e-mail. */
  send: (contactId: number) => Promise<SendSummary>;
  logger: Logger;
  now: () => Date;
}

const stopped = (reason: string): ApplyOutcome => ({ kind: "stopped", reason });

/**
 * Takes one post from its link to a sent e-mail: read, save, draft, review, send (spec 019). Only this post's contact is
 * drafted, shown or sent, and running a link again continues from the contact's status, so nothing is written twice.
 */
export class ApplyToLink {
  constructor(private readonly deps: Deps) {}

  async execute(url: string): Promise<ApplyOutcome> {
    const { page, posts, contacts, constraints, logger } = this.deps;
    const post = await page.read(url);
    if (!post) return { kind: "failed", reason: "Could not read the post." };

    if (!post.jobOffer.isJobOffer) return stopped("Not a job offer.");
    const eligibility = remoteEligibility(post.body, await constraints.findActivePhrases());
    if (!eligibility.remote) return stopped(`Not remote: ${eligibility.reason}.`);

    const saved = await posts.save(post);
    const found = await posts.findCopy(post);
    if (!found) throw new Error("The post is not in the database after saving it.");
    logger.info(saved === "saved" ? "Post saved" : "Post already stored", { postId: found.id });

    const [address] = extractEmails(found.post.body);
    const [linked] = extractEmails(post.body);
    // The stored copy is the one written from, so it must not lead to another mailbox than the link shows.
    if (address !== linked) {
      return stopped(
        `The stored copy (post #${found.id}) has the address ${address ?? "(none)"}, but this link has ${linked ?? "(none)"}. Nothing sent.`,
      );
    }
    if (!address) return stopped(`The post has no e-mail address. Saved as post #${found.id}.`);

    const contact = Contact.create({ email: address, name: found.post.authorName });
    await contacts.link(contact, found.id, this.deps.now());
    const stored = await contacts.findByEmail(contact.email);
    if (!stored) throw new Error(`No contact with e-mail ${contact.email}.`);
    return this.advance(stored.id, stored.contact.status, found.id);
  }

  /** Continues from where the contact stands: draft, review, send. */
  private async advance(contactId: number, status: string, postId: number): Promise<ApplyOutcome> {
    const { contacts, drafter, review } = this.deps;

    if (status === "new") {
      const result = await drafter.executeFor(contactId, postId);
      if (result.kind === "repeat") return stopped(`Not drafted: ${result.reason} (contact #${result.otherContactId}).`);
      if (result.kind === "rejected") return stopped(`Not drafted: ${result.reason}.`);
    }
    if (status === "new" || status === "drafted") {
      await review(contactId);
      status = (await contacts.findById(contactId))?.contact.status ?? status;
    }
    if (status !== "queued") return stopped(`Nothing sent: contact #${contactId} is ${status}.`);
    return this.sendWaiting(contactId);
  }

  private async sendWaiting(contactId: number): Promise<ApplyOutcome> {
    const { contacts, send, now } = this.deps;
    const rows = await contacts.listOutbox(["pending", "sending", "failed"]);
    for (const row of rows.filter((candidate) => candidate.contactId === contactId)) {
      const settle = `Settle it with --outbox-resolve ${row.id} sent|retry.`;
      if (row.status === "sending") return stopped(`E-mail #${row.id} is stuck. ${settle}`);
      if (row.status === "failed") return stopped(`E-mail #${row.id} has failed. ${settle}`);
      if (row.notBefore > now()) return stopped(`E-mail #${row.id} is waiting until ${row.notBefore.toISOString()}. Run the link again then.`);
    }

    const summary = await send(contactId);
    if (summary.stoppedBy === "auth") return { kind: "failed", reason: "The mailbox login failed. The e-mail is still waiting." };
    if (summary.failed > 0) return { kind: "failed", reason: "The e-mail was not accepted. See --outbox." };
    if (summary.sent > 0) return { kind: "sent" };
    if (summary.deferred > 0) return stopped("The e-mail is still waiting: it will be tried again. See --outbox.");
    const why = summary.stoppedBy === "nothing-due" ? "it was not due" : `${summary.stoppedBy.replace("-", " ")} reached`;
    return stopped(`The e-mail is still waiting: ${why}.`);
  }
}
