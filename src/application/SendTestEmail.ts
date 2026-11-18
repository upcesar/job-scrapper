import { Contact } from "../domain/Contact.js";
import { messageIdFor } from "../domain/sending.js";
import type { Logger } from "./Logger.js";
import type { MailSender } from "./MailSender.js";
import type { Clock } from "./Pacing.js";
import type { SendSettings } from "./SendOutbox.js";

const SUBJECT = "job-scrapper test e-mail";

/** Sends one fixed message to the user's own address, outside the outbox, to check delivery and authentication (spec 010). */
export class SendTestEmail {
  constructor(
    private readonly deps: { sender: MailSender; settings: SendSettings; clock: Clock; newId: () => string; logger: Logger },
  ) {}

  /** Returns the Message-ID, so the user can find the message. */
  async execute(address: string): Promise<string> {
    const { sender, settings, clock, newId, logger } = this.deps;
    const to = Contact.create({ email: address }).email;
    const messageId = messageIdFor(newId(), settings.from.address);

    try {
      await sender.verify();
      const { response } = await sender.send({
        from: settings.from,
        to,
        subject: SUBJECT,
        text: [
          `This is a test from job-scrapper, sent ${clock().toISOString()}.`,
          "",
          "If it reached your inbox (not spam) with the resume attached, sending works.",
          'To check the mailbox setup, open the message\'s "Show original" (Gmail) or headers and look for',
          "SPF: PASS, DKIM: PASS and DMARC: PASS.",
        ].join("\n"),
        messageId,
        attachment: settings.resume,
      });
      logger.info("Test e-mail sent", { domain: to.slice(to.lastIndexOf("@") + 1), code: response.slice(0, 3) });
      return messageId;
    } finally {
      sender.close();
    }
  }
}
