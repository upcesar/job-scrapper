import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { MailError, type OutgoingMail } from "../../application/MailSender.js";
import { createSmtpMailSender, SmtpMailSender } from "./SmtpMailSender.js";

function mail(): OutgoingMail {
  const path = join(mkdtempSync(join(tmpdir(), "mail-")), "cv.pdf");
  writeFileSync(path, "%PDF-1.4 fake");
  return {
    from: { name: "Alex Doe", address: "alex@example.com" },
    to: "jobs@acme.io",
    subject: "Hello",
    text: "Hi Jane",
    messageId: "<m1@example.com>",
    attachment: { path, fileName: "cv.pdf" },
  };
}

test("builds one plain-text e-mail with the resume", async () => {
  const transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  let raw = "";
  const sendMail = transporter.sendMail.bind(transporter);
  transporter.sendMail = (async (options: Parameters<typeof sendMail>[0]) => {
    const info = await sendMail(options);
    raw = (info.message as Buffer).toString("utf8");
    return info;
  }) as typeof transporter.sendMail;

  await new SmtpMailSender(transporter as unknown as Transporter).send(mail());

  assert.equal(raw.match(/^To: jobs@acme\.io$/gm)?.length, 1);
  assert.doesNotMatch(raw, /^(Cc|Bcc):/m);
  assert.match(raw, /^Message-ID: <m1@example\.com>$/m);
  assert.match(raw, /^From: Alex Doe <alex@example\.com>$/m);
  assert.match(raw, /Content-Type: text\/plain/);
  assert.match(raw, /filename=cv\.pdf/);
  assert.match(raw, /application\/pdf/);
});

/** A transporter whose calls reject with a nodemailer-shaped error. */
function failing(code: string | undefined, responseCode: number | undefined): Transporter {
  const error = () => Object.assign(new Error("535 auth failed for alex@example.com"), { code, responseCode });
  return {
    sendMail: async () => {
      throw error();
    },
    verify: async () => {
      throw error();
    },
    close: () => {},
  } as unknown as Transporter;
}

for (const [code, responseCode, kind, message] of [
  ["EAUTH", 535, "auth", "The mailbox rejected SMTP_USER or SMTP_PASS. Check them in .env."],
  ["EENVELOPE", 550, "permanent", "Rejected by the server (550)."],
  ["ECONNECTION", undefined, "temporary", "Temporary failure (ECONNECTION)."],
] as const) {
  test(`a ${code} failure becomes a ${kind} MailError without the server's text`, async () => {
    await assert.rejects(new SmtpMailSender(failing(code, responseCode)).send(mail()), (error: unknown) => {
      assert.ok(error instanceof MailError);
      assert.equal(error.kind, kind);
      assert.equal(error.message, message);
      assert.ok(!error.message.includes("alex@example.com"));
      return true;
    });
  });
}

test("verify maps an auth failure too", async () => {
  await assert.rejects(new SmtpMailSender(failing("EAUTH", 535)).verify(), (error: unknown) => {
    assert.ok(error instanceof MailError);
    assert.equal(error.kind, "auth");
    return true;
  });
});

test("createSmtpMailSender uses TLS on 465 with certificate checks", () => {
  const sender = createSmtpMailSender({ host: "smtp.example.com", port: 465, user: "alex@example.com", pass: "p" });
  const options = (sender.transporter as unknown as { options: Record<string, unknown> }).options;

  assert.equal(options.host, "smtp.example.com");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.deepEqual(options.tls, { rejectUnauthorized: true });
  assert.equal(options.connectionTimeout, 30_000);
  assert.equal(options.greetingTimeout, 30_000);
  assert.equal(options.socketTimeout, 30_000);
  sender.close();
});

test("an address nodemailer would split into several recipients is refused", async () => {
  let sent = false;
  const transporter = { sendMail: async () => ((sent = true), { response: "250" }), close: () => {} } as unknown as Transporter;
  for (const to of ["a,b@x.com", "a;b@x.com", "a@x.com b@y.com", "A <a@x.com>"]) {
    await assert.rejects(new SmtpMailSender(transporter).send({ ...mail(), to }), (error: unknown) => {
      assert.ok(error instanceof MailError);
      assert.equal(error.kind, "permanent");
      assert.equal(error.message, "Not a single e-mail address; fix it with --mark and review.");
      return true;
    });
  }
  assert.equal(sent, false);
});
