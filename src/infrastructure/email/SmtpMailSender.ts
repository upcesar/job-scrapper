import nodemailer, { type Transporter } from "nodemailer";
import { MailError, type MailSender, type OutgoingMail } from "../../application/MailSender.js";
import { classifySmtpError } from "./smtpErrors.js";

const TIMEOUT_MS = 30_000;
const SINGLE_ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** MailSender over SMTP with nodemailer (spec 010). */
export class SmtpMailSender implements MailSender {
  constructor(readonly transporter: Transporter) {}

  async verify(): Promise<void> {
    try {
      await this.transporter.verify();
    } catch (error) {
      throw toMailError(error);
    }
  }

  async send(mail: OutgoingMail): Promise<{ response: string }> {
    // nodemailer splits a recipient string on , and ; so the adapter itself guarantees one recipient (spec 010).
    if (!SINGLE_ADDRESS.test(mail.to)) {
      throw new MailError("permanent", "Not a single e-mail address; fix it with --mark and review.");
    }
    try {
      const info = await this.transporter.sendMail({
        from: mail.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        messageId: mail.messageId,
        attachments: [{ filename: mail.attachment.fileName, path: mail.attachment.path, contentType: "application/pdf" }],
      });
      return { response: info.response ?? "" };
    } catch (error) {
      throw toMailError(error);
    }
  }

  close(): void {
    this.transporter.close();
  }
}

/** Implicit TLS on 465 (STARTTLS otherwise), certificates always checked. Creating it opens no connection. */
export function createSmtpMailSender(smtp: { host: string; port: number; user: string; pass: string }): SmtpMailSender {
  return new SmtpMailSender(
    nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: { user: smtp.user, pass: smtp.pass },
      tls: { rejectUnauthorized: true },
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    }),
  );
}

/** Keeps only the codes: the server's text may echo the login. */
function toMailError(error: unknown): MailError {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  const kind = classifySmtpError(code, responseCode);
  if (kind === "auth") return new MailError(kind, "The mailbox rejected SMTP_USER or SMTP_PASS. Check them in .env.");
  if (kind === "permanent") return new MailError(kind, `Rejected by the server (${responseCode}).`);
  return new MailError(kind, `Temporary failure (${code ?? responseCode ?? "unknown"}).`);
}
