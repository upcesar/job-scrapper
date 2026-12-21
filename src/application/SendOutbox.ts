import { backoffDelayMs, capsAllow, messageIdFor, randomDelayMs } from "../domain/sending.js";
import type { ClaimedMail, ContactRepository } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";
import { MailError, type MailSender } from "./MailSender.js";
import type { Clock, Random, Sleep } from "./Pacing.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface SendSettings {
  from: { name: string; address: string };
  resume: { path: string; fileName: string };
  caps: { daily: number; hourly: number };
  delay: { minS: number; maxS: number };
}

export interface SendSummary {
  sent: number;
  deferred: number;
  failed: number;
  stuck: number;
  stoppedBy: "nothing-due" | "daily-cap" | "hourly-cap" | "auth";
}

interface Deps {
  contacts: ContactRepository;
  sender: MailSender;
  settings: SendSettings;
  clock: Clock;
  sleep: Sleep;
  random: Random;
  newId: () => string;
  logger: Logger;
}

/** Sends the due outbox e-mails one at a time, within the rolling caps, with a random pause between them (spec 010). */
export class SendOutbox {
  constructor(private readonly deps: Deps) {}

  /** Every due e-mail, or only one contact's when given (spec 019). The caps always count every e-mail. */
  async execute(contactId?: number): Promise<SendSummary> {
    const { contacts, sender, settings, clock, sleep, random, newId, logger } = this.deps;
    const summary: SendSummary = { sent: 0, deferred: 0, failed: 0, stuck: 0, stoppedBy: "nothing-due" };

    try {
      // A row left `sending` may or may not have reached the recipient, so only the user can settle it.
      for (const row of await contacts.findStuck()) {
        if (contactId !== undefined && row.contactId !== contactId) continue;
        summary.stuck++;
        logger.warn("E-mail may or may not have been sent; settle with --outbox-resolve", { outboxId: row.id });
      }

      await sender.verify();

      for (;;) {
        const cap = await this.caps();
        if (cap !== "ok") {
          summary.stoppedBy = cap;
          break;
        }

        const claimed = await contacts.claimNext(clock(), messageIdFor(newId(), settings.from.address), contactId);
        if (!claimed) break;

        if ((await this.sendOne(claimed, summary)) === "auth") {
          summary.stoppedBy = "auth";
          logger.error("Sending stopped: mailbox login failed", { outboxId: claimed.id });
          break;
        }

        if ((await contacts.countDue(clock(), contactId)) > 0 && (await this.caps()) === "ok") {
          const wait = randomDelayMs(settings.delay.minS, settings.delay.maxS, random);
          logger.info("Waiting before the next e-mail", { seconds: Math.round(wait / 1000) });
          await sleep(wait);
        }
      }
    } finally {
      sender.close();
    }

    logger.info("Sending finished", { ...summary });
    return summary;
  }

  /** Sends one claimed e-mail and records the outcome. Returns "auth" when the run must stop. */
  private async sendOne(claimed: ClaimedMail, summary: SendSummary): Promise<"done" | "auth"> {
    const { contacts, sender, settings, clock, logger } = this.deps;
    const domain = claimed.to.slice(claimed.to.lastIndexOf("@") + 1);

    logger.info("Sending e-mail", {
      outboxId: claimed.id,
      to: claimed.to,
      subject: claimed.subject,
      attempt: claimed.attempts,
      messageId: claimed.messageId,
    });
    let response: string;
    try {
      ({ response } = await sender.send({
        from: settings.from,
        to: claimed.to,
        subject: claimed.subject,
        text: claimed.body,
        messageId: claimed.messageId,
        attachment: settings.resume,
      }));
    } catch (error) {
      if (!(error instanceof MailError) || error.kind === "auth") {
        // Nothing was accepted, so the row goes back as it was.
        await contacts.releaseClaim(claimed.id);
        if (error instanceof MailError) return "auth";
        throw error;
      }

      const wait = error.kind === "temporary" ? backoffDelayMs(claimed.attempts) : null;
      if (wait !== null) {
        const retryAt = new Date(clock().getTime() + wait);
        await contacts.deferSend(claimed.id, retryAt, error.message);
        summary.deferred++;
        logger.warn("E-mail deferred", { outboxId: claimed.id, domain, reason: error.message, retryAt: retryAt.toISOString() });
      } else {
        await contacts.failSend(claimed.id, error.message);
        summary.failed++;
        logger.warn("E-mail failed", { outboxId: claimed.id, domain, reason: error.message, attempts: claimed.attempts });
      }
      return "done";
    }

    // Logged before recording: if recording fails, this line is the only proof the server took the e-mail.
    logger.info("E-mail sent", { outboxId: claimed.id, domain, code: response.slice(0, 3) });
    try {
      await contacts.markSent(claimed.id, clock());
    } catch (error) {
      logger.error(`E-mail ${claimed.id} was accepted by the server but not recorded; run --outbox-resolve ${claimed.id} sent`, {
        outboxId: claimed.id,
      });
      throw error;
    }
    summary.sent++;
    return "done";
  }

  private async caps(): Promise<ReturnType<typeof capsAllow>> {
    const { contacts, settings, clock } = this.deps;
    const now = clock().getTime();
    const lastHour = await contacts.sentSince(new Date(now - HOUR_MS));
    const lastDay = await contacts.sentSince(new Date(now - DAY_MS));
    return capsAllow({ lastHour, lastDay }, settings.caps);
  }
}
