/** An e-mail as the user edits it: "To:" and "Subject:" headers, a blank line, then the body (spec 009). */
export interface MessageText {
  to?: string;
  subject: string;
  body: string;
}

const HEADER = /^([A-Za-z][A-Za-z-]*):\s*(.*)$/;

/** Reads the edited text back. CRLF line endings are fine. */
export function parseMessage(text: string): MessageText {
  // Some editors save UTF-8 with a byte order mark, which would hide the first header.
  const lines = text.replace(/^﻿/, "").replace(/\r\n/g, "\n").split("\n");
  const headers: { to?: string; subject?: string } = {};

  let index = 0;
  for (; index < lines.length && lines[index]!.trim() !== ""; index++) {
    const match = lines[index]!.match(HEADER);
    if (!match) break;
    const name = match[1]!;
    const key = name.toLowerCase();
    if (key !== "to" && key !== "subject") throw new Error(`Unknown header "${name}". Use To: and Subject:.`);
    headers[key] = match[2]!.trim();
  }

  if (!headers.subject) throw new Error('A message needs a "Subject:" line at the top.');
  const body = lines.slice(index).join("\n").trim();
  if (!body) throw new Error("The message body is empty.");

  return headers.to === undefined ? { subject: headers.subject, body } : { to: headers.to, subject: headers.subject, body };
}

export function formatMessage(message: MessageText): string {
  const to = message.to === undefined ? "" : `To: ${message.to}\n`;
  return `${to}Subject: ${message.subject}\n\n${message.body}\n`;
}
