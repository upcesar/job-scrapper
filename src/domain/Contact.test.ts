import { test } from "node:test";
import assert from "node:assert/strict";
import { canMove, Contact, CONTACT_STATUSES, type ContactStatus, isContactStatus } from "./Contact.js";

/** The transition table from spec 008. */
const ALLOWED: Record<ContactStatus, ContactStatus[]> = {
  new: ["drafted", "skipped", "emailed", "do_not_contact"],
  drafted: ["queued", "skipped", "do_not_contact"],
  queued: ["emailed", "drafted", "do_not_contact"],
  emailed: ["replied", "interview", "rejected", "closed", "do_not_contact"],
  replied: ["interview", "rejected", "closed", "do_not_contact"],
  interview: ["rejected", "closed", "do_not_contact"],
  rejected: ["closed", "do_not_contact"],
  skipped: ["do_not_contact"],
  closed: ["do_not_contact"],
  do_not_contact: [],
};

test("a new contact starts as new, with a trimmed lowercase address", () => {
  const contact = Contact.create({ email: " Jobs@Acme.io ", name: "Jane" });

  assert.equal(contact.email, "jobs@acme.io");
  assert.equal(contact.status, "new");
  assert.equal(contact.name, "Jane");
});

test("rejects an invalid address", () => {
  assert.throws(() => Contact.create({ email: "not-an-email" }), /Invalid e-mail address/);
});

test("follows the transition table", () => {
  for (const from of CONTACT_STATUSES) {
    for (const to of CONTACT_STATUSES) {
      assert.equal(canMove(from, to), ALLOWED[from].includes(to), `${from} → ${to}`);
    }
  }
  assert.equal(canMove("new", "replied"), false);
  assert.equal(canMove("emailed", "new"), false);
  assert.equal(canMove("closed", "emailed"), false);
});

test("do_not_contact is final", () => {
  for (const status of CONTACT_STATUSES) assert.equal(canMove("do_not_contact", status), false);
});

test("moveTo returns a new contact and keeps the original", () => {
  const contact = Contact.create({ email: "a@b.io" });

  assert.equal(contact.moveTo("emailed").status, "emailed");
  assert.equal(contact.status, "new");
});

test("moveTo rejects a forbidden move", () => {
  assert.throws(() => Contact.create({ email: "a@b.io" }).moveTo("replied"), {
    message: "Cannot move a contact from new to replied.",
  });
});

test("isContactStatus", () => {
  assert.equal(isContactStatus("emailed"), true);
  assert.equal(isContactStatus("spam"), false);
});
