import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContactStatus } from "../domain/Contact.js";
import type { ClaimedMail, ContactRepository, OutboxRow, OutboxStatus } from "./ContactRepository.js";
import type { LogFields, Logger } from "./Logger.js";
import { MailError, type MailSender, type OutgoingMail } from "./MailSender.js";
import { SendOutbox, type SendSettings } from "./SendOutbox.js";

const start = new Date("2026-11-18T12:00:00.000Z");
const HOUR = 3_600_000;

const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};

interface Row {
  id: number;
  contactId: number;
  contactStatus: ContactStatus;
  to: string;
  status: OutboxStatus;
  attempts: number;
  notBefore: Date;
  messageId: string | null;
  sentAt: Date | null;
}

/** Due pending rows of queued contacts, plus `sent` rows sent at the given offsets (ms before start). */
function fakeContacts(rows: Partial<Row>[], sentAgo: number[] = []) {
  let nextId = 1;
  const all: Row[] = rows.map((r) => ({
    id: nextId++,
    contactId: nextId,
    contactStatus: "queued",
    to: "jobs@acme.io",
    status: "pending",
    attempts: 0,
    notBefore: start,
    messageId: null,
    sentAt: null,
    ...r,
  }));
  for (const ago of sentAgo) {
    all.push({ id: nextId++, contactId: 0, contactStatus: "emailed", to: "x@y.io", status: "sent", attempts: 1, notBefore: start, messageId: null, sentAt: new Date(start.getTime() - ago) });
  }
  const calls: string[] = [];
  const row = (id: number) => all.find((r) => r.id === id)!;
  const due = (now: Date, contactId?: number) =>
    all.filter((r) => (contactId === undefined || r.contactId === contactId) && r.status === "pending" && r.notBefore <= now && r.contactStatus === "queued");
  const toOutboxRow = (r: Row): OutboxRow => ({
    id: r.id, contactId: r.contactId, kind: "initial", to: r.to, subject: "Hello", body: "Hi", messageId: r.messageId,
    status: r.status, attempts: r.attempts, notBefore: r.notBefore, lastError: null, sentAt: r.sentAt,
  });

  const contacts: ContactRepository = {
    link: notUsed, findAll: notUsed, findById: notUsed, findByEmail: notUsed, findByPostId: notUsed, findOutreachHistory: notUsed, history: notUsed, changeStatus: notUsed,
    createDraft: notUsed, findDrafts: notUsed, approveDraft: notUsed, dismissDraft: notUsed, rewriteDraft: notUsed, cancelDraft: notUsed,
    listOutbox: notUsed, resolveOutbox: notUsed,
    async findStuck() {
      return all.filter((r) => r.status === "sending").map(toOutboxRow);
    },
    async sentSince(at) {
      return all.filter((r) => r.status === "sent" && r.sentAt! >= at).length;
    },
    async countDue(now, contactId) {
      return due(now, contactId).length;
    },
    async claimNext(now, messageId, contactId): Promise<ClaimedMail | null> {
      calls.push("claimNext");
      const r = due(now, contactId)[0];
      if (!r) return null;
      r.status = "sending";
      r.attempts++;
      r.messageId ??= messageId;
      return { id: r.id, contactId: r.contactId, to: r.to, subject: "Hello", body: "Hi", messageId: r.messageId, attempts: r.attempts };
    },
    async markSent(id, at) {
      calls.push(`markSent(${id})`);
      Object.assign(row(id), { status: "sent", sentAt: at, contactStatus: "emailed" });
    },
    async deferSend(id, notBefore) {
      calls.push(`deferSend(${id}, ${notBefore.getTime() - start.getTime()})`);
      Object.assign(row(id), { status: "pending", notBefore });
    },
    async failSend(id) {
      calls.push(`failSend(${id})`);
      row(id).status = "failed";
    },
    async releaseClaim(id) {
      calls.push(`releaseClaim(${id})`);
      Object.assign(row(id), { status: "pending", attempts: row(id).attempts - 1 });
    },
  };
  return { contacts, calls, all };
}

/** Each send takes the next outcome: "ok" or an Error to throw. */
function fakeSender(outcomes: ("ok" | Error)[] = [], verifyError?: Error) {
  const mails: OutgoingMail[] = [];
  let verified = 0;
  let closed = 0;
  const sender: MailSender = {
    async verify() {
      verified++;
      if (verifyError) throw verifyError;
    },
    async send(mail) {
      mails.push(mail);
      const outcome = outcomes.shift() ?? "ok";
      if (outcome !== "ok") throw outcome;
      return { response: "250 2.0.0 Ok: queued as ABC" };
    },
    close() {
      closed++;
    },
  };
  return { sender, mails, verified: () => verified, closed: () => closed };
}

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

const settings: SendSettings = {
  from: { name: "Alex Doe", address: "alex@example.com" },
  resume: { path: "artifacts/cv.pdf", fileName: "cv.pdf" },
  caps: { daily: 15, hourly: 10 },
  delay: { minS: 30, maxS: 90 },
};

function run(repo: ReturnType<typeof fakeContacts>, mail: ReturnType<typeof fakeSender>) {
  let now = start;
  const sleeps: number[] = [];
  let ids = 0;
  const log = fakeLogger();
  const useCase = new SendOutbox({
    contacts: repo.contacts,
    sender: mail.sender,
    settings,
    clock: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now = new Date(now.getTime() + ms);
    },
    random: () => 0.5,
    newId: () => `u${++ids}`,
    logger: log.logger,
  });
  return { execute: (contactId?: number) => useCase.execute(contactId), sleeps, entries: log.entries };
}

test("sends every due row, pacing between sends only", async () => {
  const repo = fakeContacts([{}, {}, {}]);
  const mail = fakeSender();
  const r = run(repo, mail);

  assert.deepEqual(await r.execute(), { sent: 3, deferred: 0, failed: 0, stuck: 0, stoppedBy: "nothing-due" });
  assert.deepEqual(r.sleeps, [60_000, 60_000]);
  assert.deepEqual(mail.mails.map((m) => m.messageId), ["<u1@example.com>", "<u2@example.com>", "<u3@example.com>"]);
  assert.deepEqual(mail.mails[0], {
    from: settings.from, to: "jobs@acme.io", subject: "Hello", text: "Hi", messageId: "<u1@example.com>", attachment: settings.resume,
  });
  assert.equal(mail.closed(), 1);
});

test("stops at the hourly cap, counting earlier sends", async () => {
  const repo = fakeContacts([{}, {}, {}], Array.from({ length: 9 }, () => 10 * 60_000));
  const mail = fakeSender();

  assert.deepEqual(await run(repo, mail).execute(), { sent: 1, deferred: 0, failed: 0, stuck: 0, stoppedBy: "hourly-cap" });
  assert.equal(mail.closed(), 1);
});

test("stops at the daily cap", async () => {
  const repo = fakeContacts([{}], Array.from({ length: 15 }, () => 5 * HOUR));
  const mail = fakeSender();

  assert.deepEqual(await run(repo, mail).execute(), { sent: 0, deferred: 0, failed: 0, stuck: 0, stoppedBy: "daily-cap" });
  assert.equal(mail.mails.length, 0);
  assert.equal(mail.verified(), 1);
  assert.equal(mail.closed(), 1);
});

test("a temporary failure backs off, the third becomes failed", async () => {
  const repo = fakeContacts([{}, { attempts: 2 }]);
  const mail = fakeSender([new MailError("temporary", "Temporary failure (421)."), new MailError("temporary", "Temporary failure (421).")]);

  const summary = await run(repo, mail).execute();

  assert.deepEqual(summary, { sent: 0, deferred: 1, failed: 1, stuck: 0, stoppedBy: "nothing-due" });
  assert.ok(repo.calls.includes("deferSend(1, 300000)"));
  assert.ok(repo.calls.includes("failSend(2)"));
  assert.equal(mail.closed(), 1);
});

test("a permanent failure fails at once", async () => {
  const repo = fakeContacts([{}]);
  const mail = fakeSender([new MailError("permanent", "Rejected by the server (550).")]);

  assert.deepEqual(await run(repo, mail).execute(), { sent: 0, deferred: 0, failed: 1, stuck: 0, stoppedBy: "nothing-due" });
  assert.ok(repo.calls.includes("failSend(1)"));
  assert.equal(mail.closed(), 1);
});

test("a login lost mid-run releases the claim and stops", async () => {
  const repo = fakeContacts([{}, {}, {}]);
  const mail = fakeSender(["ok", new MailError("auth", "The mailbox rejected SMTP_USER or SMTP_PASS. Check them in .env.")]);
  const r = run(repo, mail);

  assert.deepEqual(await r.execute(), { sent: 1, deferred: 0, failed: 0, stuck: 0, stoppedBy: "auth" });
  assert.ok(repo.calls.includes("releaseClaim(2)"));
  assert.equal(mail.mails.length, 2);
  assert.ok(r.entries.some((e) => e.level === "error" && e.message === "Sending stopped: mailbox login failed"));
  assert.equal(mail.closed(), 1);
});

test("a failed verify stops before any row is touched", async () => {
  const repo = fakeContacts([{}]);
  const reason = "The mailbox rejected SMTP_USER or SMTP_PASS. Check them in .env.";
  const mail = fakeSender([], new MailError("auth", reason));

  await assert.rejects(run(repo, mail).execute(), { message: reason });
  assert.ok(!repo.calls.includes("claimNext"));
  assert.equal(mail.closed(), 1);
});

test("stuck rows are reported and left alone", async () => {
  const repo = fakeContacts([{ status: "sending", attempts: 1 }]);
  const mail = fakeSender();
  const r = run(repo, mail);

  assert.deepEqual(await r.execute(), { sent: 0, deferred: 0, failed: 0, stuck: 1, stoppedBy: "nothing-due" });
  const warning = r.entries.find((e) => e.level === "warn");
  assert.equal(warning?.fields?.outboxId, 1);
  assert.match(warning?.message ?? "", /settle with --outbox-resolve/);
  assert.equal(mail.mails.length, 0);
  assert.equal(mail.closed(), 1);
});

test("a contact moved away is never sent", async () => {
  const repo = fakeContacts([{ contactStatus: "do_not_contact" }]);
  const mail = fakeSender();

  assert.equal((await run(repo, mail).execute()).sent, 0);
  assert.equal(mail.mails.length, 0);
  assert.equal(mail.closed(), 1);
});

test("logs every e-mail before sending it, with its address, subject, attempt and Message-ID", async () => {
  const repo = fakeContacts([{}, {}]);
  const mail = fakeSender(["ok", new MailError("permanent", "Rejected by the server (550).")]);
  const r = run(repo, mail);
  await r.execute();

  const sending = r.entries.filter((e) => e.message === "Sending e-mail");
  assert.deepEqual(sending.map((e) => e.fields), [
    { outboxId: 1, to: "jobs@acme.io", subject: "Hello", attempt: 1, messageId: "<u1@example.com>" },
    { outboxId: 2, to: "jobs@acme.io", subject: "Hello", attempt: 1, messageId: "<u2@example.com>" },
  ]);
  // Each "Sending e-mail" line comes before that e-mail's outcome.
  const order = r.entries.map((e) => e.message).filter((m) => m.startsWith("Sending e-mail") || m.startsWith("E-mail"));
  assert.deepEqual(order, ["Sending e-mail", "E-mail sent", "Sending e-mail", "E-mail failed"]);
  const sent = r.entries.find((e) => e.message === "E-mail sent");
  assert.deepEqual(sent?.fields, { outboxId: 1, domain: "acme.io", code: "250" });
  assert.equal(mail.closed(), 1);
});

test("logs the wait before the next e-mail", async () => {
  const r = run(fakeContacts([{}, {}]), fakeSender());
  await r.execute();

  const waits = r.entries.filter((e) => e.message === "Waiting before the next e-mail");
  assert.deepEqual(waits.map((e) => e.fields), [{ seconds: 60 }]);
});

test("an unexpected error releases the claim and rethrows", async () => {
  const repo = fakeContacts([{}]);
  const mail = fakeSender([new Error("boom")]);

  await assert.rejects(run(repo, mail).execute(), { message: "boom" });
  assert.ok(repo.calls.includes("releaseClaim(1)"));
  assert.equal(mail.closed(), 1);
});

test("an e-mail the server accepted but that could not be recorded says so", async () => {
  const repo = fakeContacts([{}]);
  repo.contacts.markSent = async () => {
    throw new Error("database is locked");
  };
  const mail = fakeSender();
  const r = run(repo, mail);

  await assert.rejects(r.execute(), { message: "database is locked" });
  const accepted = r.entries.find((e) => e.message === "E-mail sent");
  assert.deepEqual(accepted?.fields, { outboxId: 1, domain: "acme.io", code: "250" });
  const lost = r.entries.find((e) => e.level === "error");
  assert.match(lost?.message ?? "", /accepted by the server but not recorded; run --outbox-resolve 1 sent/);
  assert.equal(mail.closed(), 1);
});

test("execute with a contact id sends only that contact's e-mail and ignores other stuck rows", async () => {
  const repo = fakeContacts([{ contactId: 7 }, { contactId: 8 }, { contactId: 7, status: "sending" }]);
  const mail = fakeSender();
  const r = run(repo, mail);

  assert.deepEqual(await r.execute(8), { sent: 1, deferred: 0, failed: 0, stuck: 0, stoppedBy: "nothing-due" });
  assert.equal(repo.all[0]?.status, "pending");
  assert.deepEqual(r.sleeps, []);
});
