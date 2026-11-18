import type { Contact, ContactStatus } from "../domain/Contact.js";
import type { Language } from "../domain/detectLanguage.js";

export type LinkResult = "created" | "linked" | "known";

export interface ContactPostRef {
  id: number;
  url: string | null;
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
}

export interface Draft extends DraftContent, DraftMeta {
  id: number;
  contactId: number;
  contactName: string | null;
  posts: ContactPostRef[];
}

export type DismissStatus = "skipped" | "do_not_contact";

/** Port: where contacts, their history and their outbox rows are stored (specs 008 and 009). */
export interface ContactRepository {
  /** Creates the contact if its address is new; links the post either way. */
  link(contact: Contact, postId: number, at: Date): Promise<LinkResult>;
  /** Ordered by id; filtered by status when given. */
  findAll(status?: ContactStatus): Promise<StoredContact[]>;
  findById(id: number): Promise<StoredContact | null>;
  /** Oldest first. */
  history(id: number): Promise<ContactEvent[]>;
  /** Throws `Contact ${id} is not ${from}.` and writes nothing when the stored status differs. */
  changeStatus(id: number, from: ContactStatus, to: ContactStatus, note: string | null, at: Date): Promise<void>;
  /** One transaction: a draft outbox row, the contact new → drafted, and an event. Returns the row id. */
  createDraft(contactId: number, content: DraftContent, meta: DraftMeta, at: Date): Promise<number>;
  /** Drafts of contacts still `drafted`, oldest first. */
  findDrafts(): Promise<Draft[]>;
  /** One transaction: the draft becomes pending with this content, the contact drafted → queued, and an event. */
  approveDraft(id: number, content: DraftContent, at: Date): Promise<void>;
  /** One transaction: the draft is cancelled and the contact drafted → status. */
  dismissDraft(id: number, status: DismissStatus, at: Date): Promise<void>;
}
