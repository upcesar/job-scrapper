import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContactStatus } from "./Contact.js";
import { companyDomain, mailboxKey, repeatSkip, type OutreachFact } from "./repeatOutreach.js";

const now = new Date("2026-11-25T12:00:00Z");
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

const fact = (id: number, email: string, status: ContactStatus, emailedAt: Date | null = null, hasOutbox = false): OutreachFact => ({
  id,
  email,
  status,
  emailedAt,
  hasOutbox,
});

test("the same Gmail mailbox is recognised through dots, plus tags and googlemail.com", () => {
  assert.equal(mailboxKey("Anna.K+jobs@gmail.com"), "annak@gmail.com");
  assert.equal(mailboxKey("annak@googlemail.com"), "annak@gmail.com");
  assert.notEqual(mailboxKey("a.k@outlook.com"), mailboxKey("ak@outlook.com"));
  assert.notEqual(mailboxKey("annak+jobs@acme.io"), mailboxKey("annak@acme.io"));
});

test("a company domain is the part after @, and free-mail providers have none", () => {
  assert.equal(companyDomain("Jane@Acme.IO"), "acme.io");
  for (const free of ["a@gmail.com", "a@outlook.com", "a@yahoo.com", "a@proton.me", "a@GMAIL.com"]) assert.equal(companyDomain(free), null);
  assert.equal(companyDomain("not-an-address"), null);
});

test("a contact whose mailbox was already contacted is skipped, with the earlier contact and date", () => {
  const earlier = fact(1, "anna.k@gmail.com", "emailed", daysAgo(3));

  assert.deepEqual(repeatSkip({ id: 2, email: "annak+jobs@googlemail.com" }, [earlier], now, 30), {
    reason: "already e-mailed",
    otherContactId: 1,
    at: earlier.emailedAt,
  });
});

test("a mailbox match counts for any non-new status, a live outbox row, but not for another new contact", () => {
  for (const status of ["drafted", "queued", "emailed", "replied", "skipped", "do_not_contact"] as const) {
    assert.equal(repeatSkip({ id: 2, email: "a@acme.io" }, [fact(1, "a@acme.io", status)], now, 30)?.reason, "already e-mailed", status);
  }
  assert.equal(repeatSkip({ id: 2, email: "a@acme.io" }, [fact(1, "a@acme.io", "new", null, true)], now, 30)?.reason, "already e-mailed");
  assert.equal(repeatSkip({ id: 2, email: "a@acme.io" }, [fact(1, "a@acme.io", "new")], now, 30), null);
});

test("the mailbox check stays on when the company check is off", () => {
  assert.equal(repeatSkip({ id: 2, email: "a@acme.io" }, [fact(1, "a@acme.io", "emailed", daysAgo(1))], now, 0)?.reason, "already e-mailed");
});

test("a colleague waiting for review or sending blocks the company", () => {
  for (const status of ["drafted", "queued"] as const) {
    assert.deepEqual(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", status)], now, 30), {
      reason: "same company in the queue",
      otherContactId: 1,
      at: null,
    });
  }
});

test("a colleague e-mailed inside the cool-down blocks the company, outside it does not", () => {
  assert.deepEqual(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", "emailed", daysAgo(29))], now, 30), {
    reason: "same company e-mailed",
    otherContactId: 1,
    at: daysAgo(29),
  });
  assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", "emailed", daysAgo(31))], now, 30), null);
});

test("a colleague who later replied or was closed still counts as e-mailed", () => {
  for (const status of ["replied", "interview", "rejected", "closed"] as const) {
    assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", status, daysAgo(2))], now, 30)?.reason, "same company e-mailed", status);
  }
});

test("the most recent colleague e-mail is the one reported", () => {
  const skip = repeatSkip(
    { id: 9, email: "z@acme.io" },
    [fact(1, "a@acme.io", "emailed", daysAgo(20)), fact(2, "b@acme.io", "emailed", daysAgo(5))],
    now,
    30,
  );
  assert.equal(skip?.otherContactId, 2);
});

test("free-mail contacts never block each other, and 0 days turns the company check off", () => {
  assert.equal(repeatSkip({ id: 2, email: "b@gmail.com" }, [fact(1, "a@gmail.com", "emailed", daysAgo(1))], now, 30), null);
  assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", "queued")], now, 0), null);
});

test("another domain, a colleague never e-mailed, and the contact itself do not block", () => {
  assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@other.io", "emailed", daysAgo(1))], now, 30), null);
  assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(1, "a@acme.io", "new")], now, 30), null);
  assert.equal(repeatSkip({ id: 2, email: "b@acme.io" }, [fact(2, "b@acme.io", "emailed", daysAgo(1))], now, 30), null);
});
