import type { Contact, ContactStatus } from "../domain/Contact.js";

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

/** Port: where contacts and their history are stored (spec 008). */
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
}
