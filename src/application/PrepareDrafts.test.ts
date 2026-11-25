import { test } from "node:test";
import assert from "node:assert/strict";
import { Contact, type ContactStatus } from "../domain/Contact.js";
import type { EmailPrompt } from "../domain/buildEmailPrompt.js";
import { Post } from "../domain/Post.js";
import type { ContactRepository, DraftContent, DraftMeta, StoredContact } from "./ContactRepository.js";
import type { EmailWriter, WrittenEmail } from "./EmailWriter.js";
import type { LogFields, Logger } from "./Logger.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";
import { PrepareDrafts } from "./PrepareDrafts.js";
import type { ProfileSource } from "./ProfileSource.js";

const now = new Date("2026-11-18T10:00:00Z");
const signature = "Alex Doe\nalex@example.com";
const profileText = [
  "## Skills\nC#, .NET, Azure",
  "## Experience\n12 years building back ends.",
  "## Problems I solve\nSlow APIs.",
  "## Location\nCity: Lisbon\nCountry: Portugal\nTime zone: WET",
  `## Signature\n${signature}`,
].join("\n\n");

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const good: WrittenEmail = { subject: "Senior .NET role", body: words(80), inputTokens: 1000, outputTokens: 200 };
const dashed: WrittenEmail = { ...good, body: `${words(80)} — done` };

const notUsed = async (): Promise<never> => {
  throw new Error("not used");
};

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

/** Replies in order; an Error in the queue is thrown instead. */
function fakeWriter(replies: (WrittenEmail | Error)[]) {
  const prompts: EmailPrompt[] = [];
  const writer: EmailWriter = {
    async write(prompt) {
      prompts.push(prompt);
      const reply = replies.shift();
      if (!reply) throw new Error("no reply queued");
      if (reply instanceof Error) throw reply;
      return reply;
    },
    async ping() {
      throw new Error("not used here");
    },
  };
  return { writer, prompts, replies };
}

function fakeContacts(stored: StoredContact[]) {
  const status = new Map<number, ContactStatus>(stored.map((s) => [s.id, s.contact.status]));
  const drafts: [number, DraftContent, DraftMeta, Date][] = [];
  const repo: ContactRepository = {
    findAll: async (filter) => stored.filter((s) => filter === undefined || status.get(s.id) === filter),
    async createDraft(contactId, content, meta, at) {
      drafts.push([contactId, content, meta, at]);
      status.set(contactId, "drafted");
      return drafts.length;
    },
    link: notUsed,
    findById: notUsed,
    findByEmail: notUsed,
    findByPostId: notUsed,
    history: notUsed,
    changeStatus: notUsed,
    findDrafts: notUsed,
    approveDraft: notUsed,
    dismissDraft: notUsed,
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
  return { repo, drafts };
}

function fakePosts(stored: StoredPost[]): PostRepository {
  return {
    findAllWithIds: async () => stored,
    findById: notUsed,
    save: notUsed,
    search: notUsed,
    findAll: notUsed,
    removeNearDuplicates: notUsed,
    reclassify: notUsed,
    removeNonJobOffers: notUsed,
  };
}

const contact = (id: number, email: string, postIds: number[]): StoredContact => ({
  id,
  contact: Contact.create({ email }),
  posts: postIds.map((postId) => ({ id: postId, url: null })),
  updatedAt: now,
});

const post = (id: number, body: string): StoredPost => ({
  id,
  post: Post.create({ source: "linkedin", externalId: `urn:${id}`, authorName: "Jane Doe", body }),
});

const englishPost = (id: number, extra = "") => post(id, `We are hiring a .NET developer for our team, remote. Post ${id}. ${extra}`);

function run(options: {
  contacts: StoredContact[];
  posts: StoredPost[];
  replies: (WrittenEmail | Error)[];
  profile?: ProfileSource;
}) {
  const contacts = fakeContacts(options.contacts);
  const writer = fakeWriter(options.replies);
  const log = fakeLogger();
  const profiles = options.profile ?? { load: async () => profileText };
  const prepare = new PrepareDrafts(contacts.repo, fakePosts(options.posts), profiles, writer.writer, log.logger, () => now);
  return { prepare, contacts, writer, log };
}

test("drafts with the post's language and appends the signature", async () => {
  const portuguese = post(1, "Hiring: desenvolvedor .NET, remote. Estamos contratando, você vai trabalhar com nossa equipe. CV para JOBS@acme.io");
  const { prepare, contacts, writer } = run({ contacts: [contact(1, "jobs@acme.io", [1])], posts: [portuguese], replies: [good] });

  await prepare.execute();

  assert.deepEqual(contacts.drafts, [
    [1, { to: "jobs@acme.io", subject: good.subject, body: `${good.body}\n\n${signature}` }, { language: "pt", warnings: [] }, now],
  ]);
  assert.ok(writer.prompts[0]?.user.includes("Portuguese"));
  assert.ok(!writer.prompts[0]?.user.toLowerCase().includes("jobs@acme.io"));
  assert.ok(!writer.prompts[0]?.system.includes("jobs@acme.io"));
});

test("uses the earliest post", async () => {
  const { prepare, writer } = run({
    contacts: [contact(1, "jobs@acme.io", [5, 9])],
    posts: [englishPost(5), englishPost(9)],
    replies: [good],
  });

  await prepare.execute();

  assert.ok(writer.prompts[0]?.user.includes("Post 5."));
  assert.ok(!writer.prompts[0]?.user.includes("Post 9."));
});

test("allows the location only when the post mentions time zones", async () => {
  const { prepare, writer } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@acme.io", [2])],
    posts: [englishPost(1, "Needs EST overlap."), englishPost(2)],
    replies: [good, good],
  });

  await prepare.execute();

  assert.ok(writer.prompts[0]?.user.includes("based in Lisbon"));
  assert.ok(!writer.prompts[1]?.user.includes("Lisbon"));
});

test("logs each draft before the AI call and after it, and says when it was rewritten", async () => {
  const { prepare, log } = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [dashed, good] });

  await prepare.execute();

  const info = log.entries.filter((e) => e.level === "info");
  assert.deepEqual(
    info.map((e) => e.message),
    ["Drafting e-mail", "Draft broke style rules, asking for a rewrite", "Draft written", "Drafts prepared"],
  );
  assert.equal(info[0]?.fields?.contactId, 1);
  assert.equal(info[2]?.fields?.subject, good.subject);
  assert.equal(info[2]?.fields?.retried, true);
});

test("retries once with the problems", async () => {
  const { prepare, contacts, writer } = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [dashed, good] });

  const summary = await prepare.execute();

  assert.equal(writer.prompts.length, 2);
  assert.ok(writer.prompts[1]?.user.includes("- Use plain punctuation"));
  assert.deepEqual(contacts.drafts[0]?.[2].warnings, []);
  assert.equal(summary.withWarnings, 0);
});

test("keeps a draft that fails twice, with warnings", async () => {
  const { prepare, contacts } = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [dashed, dashed] });

  const summary = await prepare.execute();

  assert.deepEqual(contacts.drafts[0]?.[2].warnings, [
    "Use plain punctuation: no em or en dashes, curly quotes or the … character.",
  ]);
  assert.equal(summary.drafted, 1);
  assert.equal(summary.withWarnings, 1);
});

test("an AI error stops the run; a rerun continues", async () => {
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@acme.io", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, new Error("boom")],
  });

  await assert.rejects(prepare.execute(), {
    message: "Contact #2: boom Run `pnpm start --mark 2 skipped` to move past it.",
  });
  assert.deepEqual(contacts.drafts.map(([id]) => id), [1]);

  writer.replies.push(good);
  await prepare.execute();
  assert.deepEqual(contacts.drafts.map(([id]) => id), [1, 2]);
});

test("a missing or broken profile stops before any AI call", async () => {
  for (const profile of [
    { load: async () => Promise.reject(new Error("Profile data/profile.md not found.")) },
    { load: async () => profileText.replace("## Skills", "## Talents") },
  ]) {
    const { prepare, writer } = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [good], profile });
    await assert.rejects(prepare.execute());
    assert.equal(writer.prompts.length, 0);
  }
});

test("a contact without a post is counted, not drafted", async () => {
  const { prepare, contacts, log } = run({ contacts: [contact(1, "a@acme.io", [])], posts: [], replies: [] });

  const summary = await prepare.execute();

  assert.equal(summary.withoutPost, 1);
  assert.equal(contacts.drafts.length, 0);
  assert.ok(log.entries.some((e) => e.level === "warn" && e.message === "Contact without a job-offer post, no draft"));
});

test("a contact whose only post is no longer a job offer is not drafted", async () => {
  const seeker = post(1, "I'm open to new opportunities! Remote contract roles, 11+ years of experience. Reach me at jobs@acme.io");
  const { prepare, contacts, writer } = run({ contacts: [contact(1, "jobs@acme.io", [1])], posts: [seeker], replies: [] });

  const summary = await prepare.execute();

  assert.equal(summary.withoutPost, 1);
  assert.equal(contacts.drafts.length, 0);
  assert.equal(writer.prompts.length, 0);
});

test("a contact with a seeker post and an offer post is drafted from the offer", async () => {
  const seeker = post(1, "I'm open to new opportunities! Remote contract roles, 11+ years of experience. Reach me at jobs@acme.io");
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "jobs@acme.io", [1, 2])],
    posts: [seeker, englishPost(2)],
    replies: [good],
  });

  await prepare.execute();

  assert.equal(contacts.drafts.length, 1);
  assert.ok(writer.prompts[0]?.user.includes("Post 2."));
});

test("sums tokens and logs the summary", async () => {
  const { prepare, log } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@acme.io", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, good],
  });

  const summary = await prepare.execute();

  assert.deepEqual(summary, { drafted: 2, withWarnings: 0, withoutPost: 0, inputTokens: 2000, outputTokens: 400 });
  const info = log.entries.filter((e) => e.level === "info" && e.message === "Drafts prepared");
  assert.equal(info.length, 1);
  assert.deepEqual(info[0]?.fields, { ...summary });
});

test("a stopped run still logs what it drafted and spent", async () => {
  const { prepare, log } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@acme.io", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, new Error("boom")],
  });

  await assert.rejects(prepare.execute());

  const stopped = log.entries.filter((e) => e.level === "warn" && e.message === "Drafting stopped");
  assert.deepEqual(stopped.map((e) => e.fields), [{ drafted: 1, withWarnings: 0, withoutPost: 0, inputTokens: 1000, outputTokens: 200 }]);
});
