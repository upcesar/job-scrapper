import type { ContactStatus } from "./Contact.js";
import { FREE_MAIL_DOMAINS } from "./freeMailDomains.js";

/** What is known about one contact when deciding whether another may be written to (spec 015). */
export interface OutreachFact {
  id: number;
  email: string;
  status: ContactStatus;
  /** The latest time an e-mail to this contact was sent, or it was marked `emailed`. Null when never. */
  emailedAt: Date | null;
  /** True when the contact has an outbox row that is not cancelled. */
  hasOutbox: boolean;
}

export type RepeatReason = "already e-mailed" | "same company in the queue" | "same company e-mailed";

export interface RepeatSkip {
  reason: RepeatReason;
  /** The contact that causes the skip. */
  otherContactId: number;
  /** When that contact was e-mailed, when it was. */
  at: Date | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Lower case; for Gmail also without dots and without anything after a "+", since those all reach one inbox. */
export function mailboxKey(email: string): string {
  const [rawLocal = "", rawDomain = ""] = email.trim().toLowerCase().split("@");
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  if (domain !== "gmail.com") return `${rawLocal}@${domain}`;
  return `${rawLocal.split("+")[0]!.replaceAll(".", "")}@${domain}`;
}

/** The company's domain, or null for a free-mail provider (or a malformed address). */
export function companyDomain(email: string): string | null {
  const domain = email.trim().toLowerCase().split("@")[1];
  return domain && !FREE_MAIL_DOMAINS.has(domain) ? domain : null;
}

/**
 * Why a `new` contact must not get an e-mail now, or null when it may. `others` are the known contacts (the
 * candidate itself is ignored). `sameCompanyDays` of 0 turns the company checks off; the mailbox check stays.
 */
export function repeatSkip(
  candidate: { id: number; email: string },
  others: readonly OutreachFact[],
  now: Date,
  sameCompanyDays: number,
): RepeatSkip | null {
  const rest = others.filter((other) => other.id !== candidate.id);

  const key = mailboxKey(candidate.email);
  const sameMailbox = rest.find((other) => mailboxKey(other.email) === key && (other.status !== "new" || other.hasOutbox));
  if (sameMailbox) return { reason: "already e-mailed", otherContactId: sameMailbox.id, at: sameMailbox.emailedAt };

  const company = companyDomain(candidate.email);
  if (sameCompanyDays <= 0 || company === null) return null;
  const colleagues = rest.filter((other) => companyDomain(other.email) === company);

  const waiting = colleagues.find((other) => other.status === "drafted" || other.status === "queued");
  if (waiting) return { reason: "same company in the queue", otherContactId: waiting.id, at: null };

  const cutoff = now.getTime() - sameCompanyDays * DAY_MS;
  const recent = colleagues
    .filter((other) => other.emailedAt !== null && other.emailedAt.getTime() > cutoff)
    .sort((a, b) => b.emailedAt!.getTime() - a.emailedAt!.getTime())[0];
  return recent ? { reason: "same company e-mailed", otherContactId: recent.id, at: recent.emailedAt } : null;
}
