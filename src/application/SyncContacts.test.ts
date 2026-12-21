import { test } from "node:test";
import assert from "node:assert/strict";
import type { Contact } from "../domain/Contact.js";
import { Post } from "../domain/Post.js";
import type { ContactRepository, LinkResult } from "./ContactRepository.js";
import type { LogFields, Logger } from "./Logger.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";
import { SyncContacts } from "./SyncContacts.js";

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};

function fakePosts(stored: StoredPost[]): PostRepository {
  return {
    findAllWithIds: async () => stored,
    findById: notUsed,
    save: notUsed,
    findCopy: notUsed,
    setAiRemote: notUsed,
    search: notUsed,
    findAll: notUsed,
    removeNearDuplicates: notUsed,
    reclassify: notUsed,
    removeNonJobOffers: notUsed,
  };
}

/** Keeps one entry per address, like the real repository. */
function fakeContacts() {
  const byEmail = new Map<string, { contact: Contact; postIds: Set<number> }>();
  const repo: ContactRepository = {
    async link(contact, postId): Promise<LinkResult> {
      const entry = byEmail.get(contact.email);
      if (!entry) {
        byEmail.set(contact.email, { contact, postIds: new Set([postId]) });
        return "created";
      }
      if (entry.postIds.has(postId)) return "known";
      entry.postIds.add(postId);
      return "linked";
    },
    findAll: notUsed,
    findById: notUsed,
    findByEmail: notUsed,
    findByPostId: notUsed,
    findOutreachHistory: notUsed,
    history: notUsed,
    changeStatus: notUsed,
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
  return { repo, byEmail };
}

const offer = (id: number, text: string, authorName: string | null = null): StoredPost => ({
  id,
  aiRemote: null,
  post: Post.create({ source: "linkedin", externalId: `urn:${id}`, authorName, body: `Hiring: .NET developer. Location: Remote. ${text}` }),
});

function run(posts: StoredPost[]) {
  const contacts = fakeContacts();
  const log = fakeLogger();
  const sync = new SyncContacts(fakePosts(posts), contacts.repo, log.logger, () => new Date("2026-11-18T10:00:00Z"));
  return { sync, contacts, log };
}

test("creates one contact per address, named after the post author", async () => {
  const { sync, contacts } = run([offer(1, "CV to jobs@acme.io", "Jane D.")]);

  assert.deepEqual(await sync.execute(), { offers: 1, withoutAddress: 0, created: 1, linked: 0, known: 0 });
  assert.equal(contacts.byEmail.get("jobs@acme.io")?.contact.name, "Jane D.");
});

test("counts offers without an address", async () => {
  const { sync, contacts } = run([offer(1, "DM me")]);

  assert.deepEqual(await sync.execute(), { offers: 1, withoutAddress: 1, created: 0, linked: 0, known: 0 });
  assert.equal(contacts.byEmail.size, 0);
});

test("uses the first address in the post", async () => {
  const { sync, contacts } = run([offer(1, "hr@acme.io or cv@acme.io")]);

  await sync.execute();
  assert.deepEqual([...contacts.byEmail.keys()], ["hr@acme.io"]);
});

test("links a second post with the same address, in any case", async () => {
  const { sync } = run([offer(1, "jobs@acme.io"), offer(2, "JOBS@ACME.IO")]);

  const summary = await sync.execute();
  assert.equal(summary.created, 1);
  assert.equal(summary.linked, 1);
});

test("running twice creates nothing new", async () => {
  const { sync } = run([offer(1, "jobs@acme.io"), offer(2, "hr@other.io")]);
  await sync.execute();

  assert.deepEqual(await sync.execute(), { offers: 2, withoutAddress: 0, created: 0, linked: 0, known: 2 });
});

test("ignores posts the job-offer rule rejects", async () => {
  const legal: StoredPost = {
    aiRemote: null,
    id: 1,
    post: Post.create({ source: "linkedin", externalId: "urn:1", body: "Read every contract clause. Questions: law@firm.io" }),
  };
  const { sync, contacts } = run([legal]);

  assert.equal((await sync.execute()).offers, 0);
  assert.equal(contacts.byEmail.size, 0);
});

test("logs the summary", async () => {
  const { sync, log } = run([offer(1, "jobs@acme.io")]);

  const summary = await sync.execute();
  const infos = log.entries.filter((e) => e.level === "info");
  assert.equal(infos.length, 1);
  assert.equal(infos[0]?.message, "Contacts synced");
  assert.deepEqual(infos[0]?.fields, { ...summary });
});
