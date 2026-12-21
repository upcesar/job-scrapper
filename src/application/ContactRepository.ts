import type { Contact, ContactStatus } from "../domain/Contact.js";
import type { OutreachFact } from "../domain/repeatOutreach.js";
import type { Language } from "../domain/detectLanguage.js";

export type LinkResult = "created" | "linked" | "known";

export interface ContactPostRef {
  id: number;
  url: string | null;
}

/** A post as the review screen shows it, with its full text (spec 016). */
export interface DraftPost extends ContactPostRef {
  body: string;
}

export interface ContactEvent {
  from: ContactStatus | null;
  to: ContactStatus;
  note: string | null;
  at: Date;
}

export interface StoredContact {
  id: number;
  contact: Contact;
  posts: ContactPostRef[];
  updatedAt: Date;
}

/** What the e-mail says, as the user may edit it in review (spec 009). */
export interface DraftContent {
  to: string;
  subject: string;
  body: string;
}

export interface DraftMeta {
  language: Language;
  /** Style problems the model did not fix; empty when the draft passed. */
  warnings: string[];
  /** What the draft was written from (spec 017); absent on drafts written before it. */
  fingerprint?: string;
}

export interface Draft extends DraftContent, DraftMeta {
  id: number;
  contactId: number;
  contactName: string | null;
  posts: DraftPost[];
}

export type DismissStatus = "skipped" | "do_not_contact";

/** Port: where contacts, their history and their outbox rows are stored (specs 008 and 009). */
export interface ContactRepository {
  /** Creates the contact if its address is new; links the post either way. */
  link(contact: Contact, postId: number, at: Date): Promise<LinkResult>;
  /** Ordered by id; filtered by status when given. */
  findAll(status?: ContactStatus): Promise<StoredContact[]>;
  findById(id: number): Promise<StoredContact | null>;
  /** Exact match on the stored (trimmed, lower-case) address; the caller normalises. */
  findByEmail(email: string): Promise<StoredContact | null>;
  /** One fact per contact: its status, whether it has a live outbox row, and when it was last e-mailed (spec 015). */
  findOutreachHistory(): Promise<OutreachFact[]>;
  /** The contacts found in this post, ordered by id (spec 014). */
  findByPostId(postId: number): Promise<StoredContact[]>;
  /** Oldest first. */
  history(id: number): Promise<ContactEvent[]>;
  /** Throws `Contact ${id} is not ${from}.` and writes nothing when the stored status differs. */
  changeStatus(id: number, from: ContactStatus, to: ContactStatus, note: string | null, at: Date): Promise<void>;
  /** One transaction: a draft outbox row, the contact new → drafted, and an event. Returns the row id. */
  createDraft(contactId: number, content: DraftContent, meta: DraftMeta, at: Date): Promise<number>;
  /** Drafts of contacts still `drafted`, oldest first. */
  findDrafts(): Promise<Draft[]>;
  /** New text for a row still in `draft`; address and status stay (spec 017). Throws `Outbox row <id> is not a draft.` */
  rewriteDraft(id: number, content: Pick<DraftContent, "subject" | "body">, meta: DraftMeta): Promise<void>;
  /** One transaction: the draft is cancelled, the contact drafted → new, and an event naming the reason (spec 017). */
  cancelDraft(id: number, reason: string, at: Date): Promise<void>;
  /** One transaction: the draft becomes pending with this content, the contact drafted → queued, and an event. */
  approveDraft(id: number, content: DraftContent, at: Date): Promise<void>;
  /** One transaction: the draft is cancelled and the contact drafted → status. */
  dismissDraft(id: number, status: DismissStatus, at: Date): Promise<void>;

  // Spec 010: sending. Each transition throws `Outbox row <id> is not being sent.` and writes nothing unless the row is `sending`.
  /** Rows left `sending` by a run that stopped mid-send. */
  findStuck(): Promise<OutboxRow[]>;
  /** How many e-mails were sent at or after `at`. */
  sentSince(at: Date): Promise<number>;
  /** How many rows claimNext could pick at `now`, of one contact when given (spec 019). */
  countDue(now: Date, contactId?: number): Promise<number>;
  /** One transaction: the oldest due pending row of a queued contact → sending, attempts + 1, keeps an existing Message-ID. */
  claimNext(now: Date, messageId: string, contactId?: number): Promise<ClaimedMail | null>;
  /** One transaction: sending → sent, the contact queued → emailed, and an event "sent #<id>". */
  markSent(id: number, at: Date): Promise<void>;
  /** sending → pending, to be tried again from `notBefore`. */
  deferSend(id: number, notBefore: Date, error: string): Promise<void>;
  /** sending → failed. */
  failSend(id: number, error: string): Promise<void>;
  /** sending → pending without counting the attempt (the run stopped before sending). */
  releaseClaim(id: number): Promise<void>;
  /** Oldest first. */
  listOutbox(statuses: readonly OutboxStatus[]): Promise<OutboxRow[]>;
  /** "sent": a stuck row is recorded as sent. "retry": a stuck or failed row is pending again from `at` (failed rows restart their attempts). */
  resolveOutbox(id: number, outcome: "sent" | "retry", at: Date): Promise<void>;
}

/** Spec 010. draft → pending (approved) → sending (claimed) → sent | pending (retry) | failed; cancelled when dropped. */
export type OutboxStatus = "draft" | "pending" | "sending" | "sent" | "failed" | "cancelled";

export interface OutboxRow {
  id: number;
  contactId: number;
  kind: string;
  to: string;
  subject: string;
  body: string;
  messageId: string | null;
  status: OutboxStatus;
  attempts: number;
  notBefore: Date;
  lastError: string | null;
  sentAt: Date | null;
}

/** A row claimed for sending: it is `sending` until markSent, deferSend, failSend or releaseClaim. */
export interface ClaimedMail {
  id: number;
  contactId: number;
  to: string;
  subject: string;
  body: string;
  messageId: string;
  attempts: number;
}
