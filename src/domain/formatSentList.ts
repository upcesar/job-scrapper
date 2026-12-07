export type SentFilter = "all" | "success" | "failed";

export interface SentMail {
  id: number;
  contactId: number;
  to: string;
  subject: string;
  /** "sent" or "failed"; the caller passes no other status. */
  status: string;
  sentAt: Date | null;
  notBefore: Date;
  lastError: string | null;
}

const SUBJECT_WIDTH = 40;

const EMPTY: Record<SentFilter, string> = {
  all: "No e-mail sent or failed yet.",
  success: "No e-mail sent yet.",
  failed: "No failed e-mail.",
};

/**
 * The `--sent [--success|--failed]` output (spec 018): one line per e-mail, oldest first, then the total.
 * `filter` only chooses the total and the empty message. A failed e-mail has no failure time stored, so
 * it shows when it was last due, as `--outbox` does.
 */
export function formatSentList(mails: readonly SentMail[], filter: SentFilter): string {
  if (mails.length === 0) return EMPTY[filter];

  const lines = [...mails]
    .sort((a, b) => (timeOf(a)?.getTime() ?? 0) - (timeOf(b)?.getTime() ?? 0) || a.id - b.id)
    .map(formatLine);
  return [...lines, total(mails, filter)].join("\n");
}

function timeOf(mail: SentMail): Date | null {
  return mail.status === "failed" ? mail.notBefore : mail.sentAt;
}

function formatLine(mail: SentMail): string {
  const failed = mail.status === "failed";
  // Cut by code points, so an emoji is never printed in half.
  const subject = Array.from(oneLine(mail.subject)).slice(0, SUBJECT_WIDTH).join("");
  return [
    `#${mail.id}`.padEnd(5),
    (timeOf(mail)?.toISOString().slice(0, 16).replace("T", " ") ?? "unknown").padEnd(16),
    `#${mail.contactId}`.padEnd(5),
    (failed ? "failed" : "success").padEnd(7),
    mail.to.padEnd(36),
    failed ? `${subject.padEnd(SUBJECT_WIDTH)} ${oneLine(mail.lastError ?? "")}` : subject,
  ]
    .join(" ")
    .trimEnd();
}

/** Server errors often span several lines; each e-mail stays on one. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

function total(mails: readonly SentMail[], filter: SentFilter): string {
  const count = mails.length;
  const noun = count === 1 ? "e-mail" : "e-mails";
  if (filter === "success") return `${count} sent ${noun}.`;
  if (filter === "failed") return `${count} failed ${noun}.`;
  const failed = mails.filter((mail) => mail.status === "failed").length;
  return `${count} ${noun}: ${count - failed} sent, ${failed} failed.`;
}
