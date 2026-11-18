import { CONTACT_STATUSES, type ContactStatus, isContactStatus } from "../domain/Contact.js";
import type { ContactRepository } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";

export interface MarkResult {
  id: number;
  email: string;
  from: ContactStatus;
  to: ContactStatus;
}

/** Validates raw input as a contact status. Shared by --mark and the --contacts filter. */
export function parseContactStatus(value: string): ContactStatus {
  if (!isContactStatus(value)) throw new Error(`Unknown status "${value}". Use one of: ${CONTACT_STATUSES.join(", ")}.`);
  return value;
}

/** Use case: the user changes a contact's status, e.g. after a reply (spec 008). */
export class MarkContact {
  constructor(
    private readonly contacts: ContactRepository,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** `to` is raw CLI input and is validated here. */
  async execute(id: number, to: string, note?: string): Promise<MarkResult> {
    const status = parseContactStatus(to);
    const stored = await this.contacts.findById(id);
    if (!stored) throw new Error(`No contact with id ${id}.`);

    const from = stored.contact.status;
    stored.contact.moveTo(status);
    await this.contacts.changeStatus(id, from, status, note ?? null, this.now());

    this.logger.info("Contact marked", { id, from, to: status });
    return { id, email: stored.contact.email, from, to: status };
  }
}
