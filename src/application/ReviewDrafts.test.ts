import { test } from "node:test";
import assert from "node:assert/strict";
import type { ContactRepository, DismissStatus, Draft, DraftContent } from "./ContactRepository.js";
import type { DraftReviewer, ReviewDecision } from "./DraftReviewer.js";
import type { LogFields, Logger } from "./Logger.js";
import { ReviewDrafts } from "./ReviewDrafts.js";

const now = new Date("2026-11-18T10:00:00Z");

const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

const draft = (id: number): Draft => ({
  id,
  contactId: id,
  contactName: null,
  posts: [],
  to: `c${id}@acme.io`,
  subject: `Subject ${id}`,
  body: `Body ${id}`,
  language: "en",
  warnings: [],
});

function fakeRepo(drafts: Draft[]) {
  const approved: [number, DraftContent, Date][] = [];
  const dismissed: [number, DismissStatus, Date][] = [];
  const repo: ContactRepository = {
    findDrafts: async () => drafts,
    async approveDraft(id, content, at) {
      if (content.to === "taken@x.io") throw new Error("Address taken@x.io already belongs to contact #9.");
      approved.push([id, content, at]);
    },
    rewriteDraft: notUsed,
    cancelDraft: notUsed,
    async dismissDraft(id, status, at) {
      dismissed.push([id, status, at]);
    },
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
    link: notUsed,
    findAll: notUsed,
    findById: notUsed,
    findByEmail: notUsed,
    findByPostId: notUsed,
    findOutreachHistory: notUsed,
    history: notUsed,
    changeStatus: notUsed,
    createDraft: notUsed,
  };
  return { repo, approved, dismissed };
}

function fakeReviewer(decisions: ReviewDecision[]) {
  const calls: { id: number; index: number; total: number; problem?: string }[] = [];
  const reviewer: DraftReviewer = {
    async review(shown, { index, total }, problem) {
      calls.push({ id: shown.id, index, total, problem });
      return decisions.shift() ?? { kind: "quit" };
    },
  };
  return { reviewer, calls };
}

const approve = (d: Draft, to = d.to): ReviewDecision => ({ kind: "approve", content: { to, subject: d.subject, body: d.body } });

function run(drafts: Draft[], decisions: ReviewDecision[]) {
  const repo = fakeRepo(drafts);
  const reviewer = fakeReviewer(decisions);
  const log = fakeLogger();
  return { review: new ReviewDrafts(repo.repo, reviewer.reviewer, log.logger, () => now), repo, reviewer, log };
}

test("applies each decision", async () => {
  const drafts = [draft(1), draft(2), draft(3)];
  const { review, repo, reviewer } = run(drafts, [approve(drafts[0]!), { kind: "skip" }, { kind: "never" }]);

  assert.deepEqual(await review.execute(), { approved: 1, skipped: 1, never: 1, remaining: 0 });
  assert.deepEqual(repo.approved, [[1, { to: "c1@acme.io", subject: "Subject 1", body: "Body 1" }, now]]);
  assert.deepEqual(repo.dismissed, [
    [2, "skipped", now],
    [3, "do_not_contact", now],
  ]);
  assert.deepEqual(
    reviewer.calls.map(({ index, total }) => `${index}/${total}`),
    ["1/3", "2/3", "3/3"],
  );
});

test("quit leaves the rest", async () => {
  const { review } = run([draft(1), draft(2), draft(3)], [{ kind: "skip" }, { kind: "quit" }]);

  assert.deepEqual(await review.execute(), { approved: 0, skipped: 1, never: 0, remaining: 2 });
});

test("a failed approval asks again with the reason", async () => {
  const drafts = [draft(1), draft(2), draft(3)];
  const { review, reviewer } = run(drafts, [approve(drafts[0]!, "taken@x.io"), { kind: "skip" }, { kind: "quit" }]);

  assert.deepEqual(await review.execute(), { approved: 0, skipped: 1, never: 0, remaining: 2 });
  assert.deepEqual(reviewer.calls.slice(0, 2), [
    { id: 1, index: 1, total: 3, problem: undefined },
    { id: 1, index: 1, total: 3, problem: "Address taken@x.io already belongs to contact #9." },
  ]);
});

test("an invalid edited address is refused before storage", async () => {
  const drafts = [draft(1)];
  const { review, repo, reviewer } = run(drafts, [approve(drafts[0]!, "not-an-email"), { kind: "quit" }]);

  await review.execute();

  assert.equal(repo.approved.length, 0);
  assert.match(reviewer.calls[1]?.problem ?? "", /Invalid e-mail address/);
});

test("the approved address is normalised", async () => {
  const drafts = [draft(1)];
  const { review, repo } = run(drafts, [approve(drafts[0]!, " HR@Acme.io ")]);

  await review.execute();

  assert.equal(repo.approved[0]?.[1].to, "hr@acme.io");
});

test("no drafts", async () => {
  const { review, reviewer } = run([], []);

  assert.deepEqual(await review.execute(), { approved: 0, skipped: 0, never: 0, remaining: 0 });
  assert.equal(reviewer.calls.length, 0);
});

test("logs the summary", async () => {
  const { review, log } = run([draft(1)], [{ kind: "skip" }]);

  await review.execute();

  const info = log.entries.filter((e) => e.level === "info" && e.message === "Review finished");
  assert.deepEqual(info.map((e) => e.fields), [{ approved: 0, skipped: 1, never: 0, remaining: 0 }]);
});

test("execute with a contact id reviews only that contact's draft", async () => {
  const { repo } = fakeRepo([draft(1), draft(2)]);
  const { reviewer, calls } = fakeReviewer([{ kind: "skip" }]);

  await new ReviewDrafts(repo, reviewer, fakeLogger().logger, () => now).execute(2);

  assert.deepEqual(calls, [{ id: 2, index: 1, total: 1, problem: undefined }]);
});
