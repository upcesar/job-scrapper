import { test } from "node:test";
import assert from "node:assert/strict";
import { ApproveAllDrafts } from "./ApproveAllDrafts.js";
import type { ContactRepository, Draft, DraftContent } from "./ContactRepository.js";
import type { LogFields, Logger } from "./Logger.js";

const now = new Date("2026-11-19T10:00:00Z");

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

const draft = (id: number, extra: Partial<Draft> = {}): Draft => ({
  id,
  contactId: id,
  contactName: null,
  posts: [],
  to: `c${id}@acme.io`,
  subject: `Subject ${id}`,
  body: `Body ${id}`,
  language: "en",
  warnings: [],
  ...extra,
});

function run(drafts: Draft[]) {
  const approved: [number, DraftContent, Date][] = [];
  const repo = {
    findDrafts: async () => drafts,
    async approveDraft(id: number, content: DraftContent, at: Date) {
      if (content.to === "taken@x.io") throw new Error("Address taken@x.io already belongs to contact #9.");
      approved.push([id, content, at]);
    },
  } as unknown as ContactRepository;
  const { logger, entries } = fakeLogger();
  return { approved, entries, execute: () => new ApproveAllDrafts(repo, logger, () => now).execute() };
}

test("approves every clean draft exactly as written", async () => {
  const r = run([draft(1), draft(2)]);

  const summary = await r.execute();

  assert.deepEqual(summary, { approved: 2, flagged: 0, failed: 0 });
  assert.deepEqual(r.approved, [
    [1, { to: "c1@acme.io", subject: "Subject 1", body: "Body 1" }, now],
    [2, { to: "c2@acme.io", subject: "Subject 2", body: "Body 2" }, now],
  ]);
});

test("a draft with warnings stays a draft for --review", async () => {
  const r = run([draft(1, { warnings: ["mentions the location"] }), draft(2)]);

  const summary = await r.execute();

  assert.deepEqual(summary, { approved: 1, flagged: 1, failed: 0 });
  assert.deepEqual(r.approved.map(([id]) => id), [2]);
  const kept = r.entries.find((e) => e.message === "Draft kept for --review");
  assert.deepEqual(kept?.fields, { draftId: 1, reason: "mentions the location" });
});

test("a draft that cannot be approved is kept and the rest go on", async () => {
  const r = run([draft(1, { to: "taken@x.io" }), draft(2, { to: "not an address" }), draft(3)]);

  const summary = await r.execute();

  assert.deepEqual(summary, { approved: 1, flagged: 0, failed: 2 });
  assert.deepEqual(r.approved.map(([id]) => id), [3]);
  const failed = r.entries.filter((e) => e.message === "Draft not approved").map((e) => e.fields?.draftId);
  assert.deepEqual(failed, [1, 2]);
});

test("logs the totals", async () => {
  const r = run([]);

  await r.execute();

  assert.deepEqual(r.entries.at(-1), { level: "info", message: "Approve-all finished", fields: { approved: 0, flagged: 0, failed: 0 } });
});
