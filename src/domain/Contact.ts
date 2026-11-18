export const CONTACT_STATUSES = [
  "new",
  "drafted",
  "queued",
  "emailed",
  "replied",
  "interview",
  "rejected",
  "skipped",
  "closed",
  "do_not_contact",
] as const;

export type ContactStatus = (typeof CONTACT_STATUSES)[number];

/** Allowed status moves (spec 008). `do_not_contact` is final. */
const TRANSITIONS: Record<ContactStatus, readonly ContactStatus[]> = {
  new: ["drafted", "skipped", "emailed", "do_not_contact"],
  drafted: ["queued", "skipped", "do_not_contact"],
  queued: ["emailed", "drafted", "do_not_contact"],
  emailed: ["replied", "interview", "rejected", "closed", "do_not_contact"],
  replied: ["interview", "rejected", "closed", "do_not_contact"],
  interview: ["rejected", "closed", "do_not_contact"],
  rejected: ["closed", "do_not_contact"],
  skipped: ["do_not_contact"],
  closed: ["do_not_contact"],
  do_not_contact: [],
};

const VALID_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isContactStatus(value: string): value is ContactStatus {
  return (CONTACT_STATUSES as readonly string[]).includes(value);
}

export function canMove(from: ContactStatus, to: ContactStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface ContactProps {
  email: string;
  name?: string | null;
  status?: ContactStatus;
}

/** A person to e-mail about job offers, one per address. */
export class Contact {
  private constructor(
    readonly email: string,
    readonly name: string | null,
    readonly status: ContactStatus,
  ) {}

  static create(props: ContactProps): Contact {
    const email = props.email.trim().toLowerCase();
    if (!VALID_EMAIL.test(email)) throw new Error(`Invalid e-mail address: ${props.email}`);
    return new Contact(email, props.name ?? null, props.status ?? "new");
  }

  moveTo(to: ContactStatus): Contact {
    if (!canMove(this.status, to)) throw new Error(`Cannot move a contact from ${this.status} to ${to}.`);
    return new Contact(this.email, this.name, to);
  }
}
