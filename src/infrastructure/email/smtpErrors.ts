import type { SmtpFailure } from "../../application/MailSender.js";

/** SMTP replies that mean the login was refused (RFC 4954). */
const AUTH_REPLIES = new Set([530, 534, 535]);

/** Maps nodemailer's error code and the server's reply code to how the send should be treated (spec 010). */
export function classifySmtpError(code: string | undefined, responseCode: number | undefined): SmtpFailure {
  if (code === "EAUTH" || (responseCode !== undefined && AUTH_REPLIES.has(responseCode))) return "auth";
  if (responseCode !== undefined && responseCode >= 500 && responseCode < 600) return "permanent";
  return "temporary";
}
