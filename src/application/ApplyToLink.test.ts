import { test } from "node:test";
import assert from "node:assert/strict";
import { Contact, type ContactStatus } from "../domain/Contact.js";
import { Post } from "../domain/Post.js";
import { ApplyToLink } from "./ApplyToLink.js";
import type { ConstraintRepository } from "./ConstraintRepository.js";
import type { ContactRepository, OutboxRow, OutboxStatus } from "./ContactRepository.js";
import type { Logger } from "./Logger.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";
import type { PrepareOneResult } from "./PrepareDrafts.js";
import type { SendSummary } from "./SendOutbox.js";

const now = new Date("2026-12-21T10:00:00Z");
const url = "https://www.linkedin.com/feed/update/urn:li:activity:1/";
const offer = "We are hiring a .NET developer for our team, remote. Send your CV to jobs@acme.io";
const post = (body: string) => Post.create({ source: "linkedin", externalId: "urn:li:activity:1", authorName: "Jane Doe", body });
const sentOne: SendSummary = { sent: 1, deferred: 0, failed: 0, stuck: 0, stoppedBy: "nothing-due" };

interface Options {
  body?: string | null;
  phrases?: string[];
  /** A copy already stored, as post #1. */
  stored?: string;
  status?: ContactStatus;
  row?: { status: OutboxStatus; notBefore?: Date };
  drafted?: PrepareOneResult;
  /** The contact's status after the review screen. */
  reviewed?: ContactStatus;
  summary?: Partial<SendSummary>;
}

async function apply(options: Options = {}) {
  const calls: string[] = [];
  const read = options.body === null ? null : post(options.body ?? offer);
  let saved: StoredPost | null = options.stored ? { id: 1, post: post(options.stored), aiRemote: null } : null;
  let email: string | null = null;
  let status: ContactStatus = options.status ?? "new";

  const posts = {
    async save(p: Post) {
      if (saved) return "duplicate";
      calls.push("save");
      saved = { id: 1, post: p, aiRemote: null };
      return "saved";
    },
    findCopy: async () => saved,
  } as unknown as PostRepository;
  const stored = () => ({ id: 1, contact: Contact.create({ email: email!, status }), posts: [{ id: 1, url }], updatedAt: now });
  const contacts = {
    async link(contact: Contact) {
      calls.push(`link ${contact.email}`);
      email = contact.email;
      return "created";
    },
    findByEmail: async () => stored(),
    findById: async () => stored(),
    async listOutbox(): Promise<OutboxRow[]> {
      const row = options.row ?? { status: "pending" };
      const mine = { id: 5, contactId: 1, status: row.status, notBefore: row.notBefore ?? now } as OutboxRow;
      return [{ ...mine, id: 4, contactId: 2, status: "failed" }, mine];
    },
  } as unknown as ContactRepository;
  const constraints = { findActivePhrases: async () => options.phrases ?? [] } as unknown as ConstraintRepository;
  const quiet = () => {};
  const logger: Logger = { debug: quiet, info: quiet, warn: quiet, error: quiet };

  const outcome = await new ApplyToLink({
    page: { read: async () => read },
    posts,
    contacts,
    constraints,
    drafter: {
      async executeFor(contactId, postId) {
        calls.push(`draft ${contactId} ${postId}`);
        const result = options.drafted ?? { kind: "drafted" };
        if (result.kind === "drafted") status = "drafted";
        return result;
      },
    },
    review: async (contactId) => {
      calls.push(`review ${contactId}`);
      status = options.reviewed ?? "queued";
    },
    send: async (contactId) => {
      calls.push(`send ${contactId}`);
      return { ...sentOne, ...options.summary };
    },
    logger,
    now: () => now,
  }).execute(url);
  return { outcome, calls };
}

const stopped = (reason: string) => ({ kind: "stopped", reason });

test("a new contact is drafted, reviewed and sent, in that order", async () => {
  const { outcome, calls } = await apply();

  assert.deepEqual(outcome, { kind: "sent" });
  assert.deepEqual(calls, ["save", "link jobs@acme.io", "draft 1 1", "review 1", "send 1"]);
});

test("an unreadable post fails and saves nothing", async () => {
  const { outcome, calls } = await apply({ body: null });

  assert.deepEqual(outcome, { kind: "failed", reason: "Could not read the post." });
  assert.deepEqual(calls, []);
});

test("a post that is not a job offer is not saved", async () => {
  const { outcome, calls } = await apply({ body: "Great weather today. Write to jobs@acme.io" });

  assert.deepEqual(outcome, stopped("Not a job offer."));
  assert.deepEqual(calls, []);
});

test("a blocked post is not saved", async () => {
  const { outcome, calls } = await apply({ body: `${offer} on site`, phrases: ["on site"] });

  assert.equal(outcome.kind, "stopped");
  assert.match("reason" in outcome ? outcome.reason : "", /^Not remote:/);
  assert.deepEqual(calls, []);
});

test("a post without an address is saved and makes no contact", async () => {
  const { outcome, calls } = await apply({ body: "We are hiring a .NET developer for our team, remote." });

  assert.deepEqual(outcome, stopped("The post has no e-mail address. Saved as post #1."));
  assert.deepEqual(calls, ["save"]);
});

test("a stored copy with another address stops the run", async () => {
  const { outcome, calls } = await apply({ stored: offer.replace("jobs@acme.io", "old@acme.io") });

  assert.deepEqual(outcome, stopped("The stored copy (post #1) has the address old@acme.io, but this link has jobs@acme.io. Nothing sent."));
  assert.deepEqual(calls, []);
});

test("a rule stop from drafting is reported and nothing is reviewed", async () => {
  const repeat = await apply({ drafted: { kind: "repeat", reason: "already e-mailed", otherContactId: 9 } });
  const rejected = await apply({ drafted: { kind: "rejected", reason: "judged not remote" } });

  assert.deepEqual(repeat.outcome, stopped("Not drafted: already e-mailed (contact #9)."));
  assert.deepEqual(rejected.outcome, stopped("Not drafted: judged not remote."));
  assert.ok(!repeat.calls.includes("review 1") && !rejected.calls.includes("review 1"));
});

test("a draft not approved sends nothing", async () => {
  for (const reviewed of ["skipped", "drafted", "do_not_contact"] as const) {
    const { outcome, calls } = await apply({ reviewed });

    assert.deepEqual(outcome, stopped(`Nothing sent: contact #1 is ${reviewed}.`));
    assert.ok(!calls.includes("send 1"));
  }
});

test("a drafted contact goes to review without a new draft", async () => {
  const { outcome, calls } = await apply({ status: "drafted" });

  assert.deepEqual(outcome, { kind: "sent" });
  assert.deepEqual(calls.slice(2), ["review 1", "send 1"]);
});

test("a queued e-mail that is due is sent without drafting or review", async () => {
  const { outcome, calls } = await apply({ status: "queued" });

  assert.deepEqual(outcome, { kind: "sent" });
  assert.deepEqual(calls.slice(2), ["send 1"]);
});

test("a queued e-mail that is not due, stuck or failed is not sent", async () => {
  const later = new Date("2026-12-21T11:00:00Z");
  const cases = [
    [{ status: "pending", notBefore: later }, "E-mail #5 is waiting until 2026-12-21T11:00:00.000Z. Run the link again then."],
    [{ status: "sending" }, "E-mail #5 is stuck. Settle it with --outbox-resolve 5 sent|retry."],
    [{ status: "failed" }, "E-mail #5 has failed. Settle it with --outbox-resolve 5 sent|retry."],
  ] as const;

  for (const [row, reason] of cases) {
    const { outcome, calls } = await apply({ status: "queued", row });

    assert.deepEqual(outcome, stopped(reason));
    assert.ok(!calls.includes("send 1"));
  }
});

test("a contact past queued is left alone", async () => {
  for (const status of ["emailed", "do_not_contact"] as const) {
    const { outcome, calls } = await apply({ status });

    assert.deepEqual(outcome, stopped(`Nothing sent: contact #1 is ${status}.`));
    assert.deepEqual(calls.slice(2), []);
  }
});

test("a mailbox problem fails the run", async () => {
  const auth = await apply({ summary: { sent: 0, stoppedBy: "auth" } });
  const rejected = await apply({ summary: { sent: 0, failed: 1 } });

  assert.deepEqual(auth.outcome, { kind: "failed", reason: "The mailbox login failed. The e-mail is still waiting." });
  assert.deepEqual(rejected.outcome, { kind: "failed", reason: "The e-mail was not accepted. See --outbox." });
});

test("a cap or a temporary failure leaves the e-mail waiting", async () => {
  const capped = await apply({ summary: { sent: 0, stoppedBy: "daily-cap" } });
  const deferred = await apply({ summary: { sent: 0, deferred: 1 } });

  assert.deepEqual(capped.outcome, stopped("The e-mail is still waiting: daily cap reached."));
  assert.deepEqual(deferred.outcome, stopped("The e-mail is still waiting: it will be tried again. See --outbox."));
});
