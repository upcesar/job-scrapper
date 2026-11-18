/** How a failed send should be treated; the use case decides retries from this alone (spec 010). */
export type SmtpFailure = "temporary" | "permanent" | "auth";

export interface OutgoingMail {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
  messageId: string;
  attachment: { path: string; fileName: string };
}

/** A failed send or login. The message is safe to log: it never repeats the server's text, which may echo the login. */
export class MailError extends Error {
  constructor(
    readonly kind: SmtpFailure,
    reason: string,
  ) {
    super(reason);
    this.name = "MailError";
  }
}

/** Port: delivers one e-mail (spec 010). Failures throw MailError. */
export interface MailSender {
  /** Logs in without sending, so wrong settings stop the run before anything is claimed. */
  verify(): Promise<void>;
  send(mail: OutgoingMail): Promise<{ response: string }>;
  close(): void;
}
