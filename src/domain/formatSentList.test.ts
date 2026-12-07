import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSentList, type SentMail } from "./formatSentList.js";

const mail = (over: Partial<SentMail>): SentMail => ({
  id: 1,
  contactId: 12,
  to: "anna@acme.io",
  subject: "Hello",
  status: "sent",
  sentAt: new Date("2026-11-19T19:30:31Z"),
  notBefore: new Date("2026-11-19T19:00:00Z"),
  lastError: null,
  ...over,
});
const failed = (over: Partial<SentMail>) => mail({ status: "failed", sentAt: null, lastError: "550 No such user", ...over });
const lines = (...mails: SentMail[]) => formatSentList(mails, "all").split("\n");

test("prints both kinds, oldest first, with the error on failed lines and a combined total", () => {
  const rejected = failed({
    id: 2,
    contactId: 7,
    to: "jobs@example.com",
    subject: "Senior .NET Backend Engineer, independent contractor",
    notBefore: new Date("2026-11-19T19:31:14Z"),
    lastError: "550 5.1.1 No such user",
  });
  const sent = mail({ subject: "Senior .NET Software Engineer, Contract Remote" });
  const given = [rejected, sent];

  assert.equal(
    formatSentList(given, "all"),
    [
      "#1    2026-11-19 19:30 #12   success anna@acme.io                         Senior .NET Software Engineer, Contract",
      "#2    2026-11-19 19:31 #7    failed  jobs@example.com                     Senior .NET Backend Engineer, independen 550 5.1.1 No such user",
      "2 e-mails: 1 sent, 1 failed.",
    ].join("\n"),
  );
  assert.deepEqual(given, [rejected, sent]);
});

test("a short subject is padded so the error lines up", () => {
  assert.ok(lines(failed({}))[0]!.endsWith(` ${"Hello".padEnd(40)} 550 No such user`));
});

test("orders by time, not id, and equal times by id", () => {
  const out = lines(
    mail({ id: 3, sentAt: new Date("2026-11-20T08:00:00Z") }),
    failed({ id: 9, notBefore: new Date("2026-11-19T08:00:00Z") }),
    mail({ id: 2, sentAt: new Date("2026-11-20T08:00:00Z") }),
  );
  assert.deepEqual(out.slice(0, 3).map((line) => line.split(" ")[0]), ["#9", "#2", "#3"]);
});

test("each form has its own total, singular for one", () => {
  const total = (mails: SentMail[], filter: "all" | "success" | "failed") => formatSentList(mails, filter).split("\n").at(-1);
  assert.equal(total([mail({})], "all"), "1 e-mail: 1 sent, 0 failed.");
  assert.equal(total([mail({})], "success"), "1 sent e-mail.");
  assert.equal(total([mail({}), mail({ id: 2 })], "success"), "2 sent e-mails.");
  assert.equal(total([failed({})], "failed"), "1 failed e-mail.");
  assert.equal(total([failed({}), failed({ id: 2 })], "failed"), "2 failed e-mails.");
});

test("each form has its own empty message", () => {
  assert.equal(formatSentList([], "all"), "No e-mail sent or failed yet.");
  assert.equal(formatSentList([], "success"), "No e-mail sent yet.");
  assert.equal(formatSentList([], "failed"), "No failed e-mail.");
});

test("a server error on several lines stays on one line", () => {
  const out = lines(failed({ lastError: "550-Mailbox unavailable\r\n550 try later" }));
  assert.equal(out.length, 2);
  assert.ok(out[0]!.endsWith(" 550-Mailbox unavailable 550 try later"));
});

test("a subject with line breaks or tabs stays on one line", () => {
  const out = lines(mail({ subject: "Senior\r\n.NET\tDeveloper" }));
  assert.equal(out.length, 2);
  assert.ok(out[0]!.endsWith(" Senior .NET Developer"));
});

test("a cut that ends in a space leaves no trailing space", () => {
  const [line] = lines(mail({ subject: `${"a".repeat(39)} tail` }));
  assert.ok(line!.endsWith(` ${"a".repeat(39)}`));
});

test("a sent row with no stored time says unknown and comes first", () => {
  const out = lines(mail({ id: 1 }), mail({ id: 2, sentAt: null }));
  assert.ok(out[0]!.startsWith("#2    unknown          #12"));
});

test("a long address is printed whole, then one space and the subject", () => {
  const to = "a.very.long.recruiter.name@subsidiary.example.com";
  assert.ok(lines(mail({ to }))[0]!.endsWith(` ${to} Hello`));
});

test("an emoji at the cut is kept whole", () => {
  const [line] = lines(mail({ subject: `${"a".repeat(39)}🚀 tail` }));
  assert.ok(line!.endsWith(`${"a".repeat(39)}🚀`));
});
