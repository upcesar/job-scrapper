import { test } from "node:test";
import assert from "node:assert/strict";
import { Contact, type ContactStatus } from "../domain/Contact.js";
import type { ContactRepository, StoredContact } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";
import { MarkContact } from "./MarkContact.js";

const now = new Date("2026-11-18T10:00:00Z");
const silent: Logger = { debug() {}, info() {}, warn() {}, error() {} };

/** Holds contact 7 (emailed) and records status changes. */
function fakeContacts() {
  const changes: [number, ContactStatus, ContactStatus, string | null, Date][] = [];
  const stored: StoredContact = {
    id: 7,
    contact: Contact.create({ email: "jobs@acme.io", status: "emailed" }),
    posts: [],
    updatedAt: now,
  };
  const notUsed = async (): Promise<never> => {
    throw new Error("not used");
  };
  const repo: ContactRepository = {
    findById: async (id) => (id === 7 ? stored : null),
    findByEmail: async () => null,
    findByPostId: async () => [],
    findOutreachHistory: async () => [],
    async changeStatus(id, from, to, note, at) {
      changes.push([id, from, to, note, at]);
    },
    link: notUsed,
    findAll: notUsed,
    history: notUsed,
    createDraft: notUsed,
    findDrafts: notUsed,
    approveDraft: notUsed,
    dismissDraft: notUsed,
    rewriteDraft: notUsed,
    cancelDraft: notUsed,
    findStuck: notUsed,
    sentSince: notUsed,
    countDue: notUsed,
    claimNext: notUsed,
    markSent: notUsed,
    deferSend: notUsed,
    failSend: notUsed,
    releaseClaim: notUsed,
    listOutbox: notUsed,
    resolveOutbox: notUsed,
  };
  return { repo, changes };
}

function run() {
  const contacts = fakeContacts();
  return { mark: new MarkContact(contacts.repo, silent, () => now), changes: contacts.changes };
}

test("moves an allowed status and records the note", async () => {
  const { mark, changes } = run();

  assert.deepEqual(await mark.execute(7, "replied", "call on Friday"), {
    id: 7,
    email: "jobs@acme.io",
    from: "emailed",
    to: "replied",
  });
  assert.deepEqual(changes, [[7, "emailed", "replied", "call on Friday", now]]);
});

test("rejects an unknown status", async () => {
  const { mark, changes } = run();

  await assert.rejects(mark.execute(7, "spam"), (error: Error) => {
    assert.match(error.message, /^Unknown status "spam"\. Use one of: new, drafted, .*do_not_contact\.$/);
    return true;
  });
  assert.equal(changes.length, 0);
});

test("rejects an unknown contact", async () => {
  const { mark } = run();

  await assert.rejects(mark.execute(99, "replied"), { message: "No contact with id 99." });
});

test("rejects a forbidden move", async () => {
  const { mark, changes } = run();

  await assert.rejects(mark.execute(7, "new"), { message: "Cannot move a contact from emailed to new." });
  assert.equal(changes.length, 0);
});

test("a missing note is stored as null", async () => {
  const { mark, changes } = run();

  await mark.execute(7, "closed");
  assert.equal(changes[0]?.[3], null);
});
