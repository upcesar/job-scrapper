import { test } from "node:test";
import assert from "node:assert/strict";
import type { Logger } from "./Logger.js";
import type { MailSender, OutgoingMail } from "./MailSender.js";
import type { SendSettings } from "./SendOutbox.js";
import { SendTestEmail } from "./SendTestEmail.js";

const settings: SendSettings = {
  from: { name: "Alex Doe", address: "alex@example.com" },
  resume: { path: "artifacts/cv.pdf", fileName: "cv.pdf" },
  caps: { daily: 15, hourly: 10 },
  delay: { minS: 30, maxS: 90 },
};

const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };

function fakeSender() {
  const mails: OutgoingMail[] = [];
  const calls: string[] = [];
  const sender: MailSender = {
    async verify() {
      calls.push("verify");
    },
    async send(mail) {
      mails.push(mail);
      return { response: "250 Ok" };
    },
    close() {
      calls.push("close");
    },
  };
  return { sender, mails, calls };
}

function useCase(sender: MailSender) {
  return new SendTestEmail({ sender, settings, clock: () => new Date("2026-11-18T12:00:00Z"), newId: () => "u1", logger: silent });
}

test("sends one message with the resume to the address", async () => {
  const fake = fakeSender();

  assert.equal(await useCase(fake.sender).execute(" Me@Example.com "), "<u1@example.com>");

  assert.equal(fake.mails.length, 1);
  const [mail] = fake.mails;
  assert.equal(mail?.to, "me@example.com");
  assert.equal(mail?.subject, "job-scrapper test e-mail");
  for (const word of ["SPF", "DKIM", "DMARC", "Show original"]) assert.ok(mail?.text.includes(word), word);
  assert.deepEqual(mail?.attachment, settings.resume);
  assert.deepEqual(mail?.from, settings.from);
  assert.deepEqual(fake.calls, ["verify", "close"]);
});

test("an invalid address is refused before connecting", async () => {
  const fake = fakeSender();

  await assert.rejects(useCase(fake.sender).execute("nope"), /Invalid e-mail address/);
  assert.ok(!fake.calls.includes("verify"));
});
