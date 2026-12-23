import { test } from "node:test";
import assert from "node:assert/strict";
import { Contact, type ContactStatus } from "../domain/Contact.js";
import type { EmailPrompt } from "../domain/buildEmailPrompt.js";
import { Post } from "../domain/Post.js";
import type { OutreachFact } from "../domain/repeatOutreach.js";
import type { ConstraintRepository, NewConstraint } from "./ConstraintRepository.js";
import type { ContactRepository, Draft, DraftContent, DraftMeta, StoredContact } from "./ContactRepository.js";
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
const good: WrittenEmail = {
  fullyRemote: true,
  blockingPhrase: "",
  needs: [],
  matches: [],
  subject: "Senior .NET role",
  body: `${words(78)} remotely successfully`,
  inputTokens: 1000,
  outputTokens: 200,
};
const dashed: WrittenEmail = { ...good, body: `${good.body} — done` };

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

function fakeContacts(stored: StoredContact[], extra: OutreachFact[] = [], existing: Draft[] = []) {
  const status = new Map<number, ContactStatus>(stored.map((s) => [s.id, s.contact.status]));
  /** What createDraft was given. */
  const drafts: [number, DraftContent, DraftMeta, Date][] = [];
  const rewrites: [number, Pick<DraftContent, "subject" | "body">, DraftMeta][] = [];
  const cancels: [number, string, Date][] = [];
  /** The unsent drafts, as findDrafts returns them. */
  let unsent = [...existing];
  const repo: ContactRepository = {
    findAll: async (filter) => stored.filter((s) => filter === undefined || status.get(s.id) === filter),
    findById: async (id) => stored.find((s) => s.id === id) ?? null,
    async createDraft(contactId, content, meta, at) {
      drafts.push([contactId, content, meta, at]);
      status.set(contactId, "drafted");
      unsent.push({ id: 100 + drafts.length, contactId, contactName: null, posts: [], ...content, ...meta });
      return drafts.length;
    },
    findDrafts: async () => [...unsent],
    async rewriteDraft(id, content, meta) {
      rewrites.push([id, content, meta]);
      unsent = unsent.map((draft) => (draft.id === id ? { ...draft, ...content, ...meta } : draft));
    },
    async cancelDraft(id, reason, at) {
      cancels.push([id, reason, at]);
      status.set(unsent.find((draft) => draft.id === id)!.contactId, "new");
      unsent = unsent.filter((draft) => draft.id !== id);
    },
    link: notUsed,
    findByEmail: notUsed,
    findByPostId: notUsed,
    findOutreachHistory: async () => [
      ...stored.map((s) => ({
        id: s.id,
        email: s.contact.email,
        status: status.get(s.id)!,
        emailedAt: null,
        hasOutbox: status.get(s.id) !== "new",
      })),
      ...extra,
    ],
    history: notUsed,
    changeStatus: notUsed,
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
  return { repo, drafts, rewrites, cancels };
}

function fakePosts(stored: StoredPost[]) {
  const verdicts: [number, boolean | null][] = [];
  const repo: PostRepository = {
    findAllWithIds: async () => stored.map((row) => ({ ...row })),
    async setAiRemote(id, verdict) {
      verdicts.push([id, verdict]);
      const row = stored.find((found) => found.id === id);
      if (row) row.aiRemote = verdict;
    },
    findById: notUsed,
    save: notUsed,
    findCopy: notUsed,
    search: notUsed,
    findAll: notUsed,
    removeNearDuplicates: notUsed,
    reclassify: notUsed,
    removeNonJobOffers: notUsed,
  };
  return { repo, verdicts };
}

function fakeConstraints(phrases: string[]) {
  const added: NewConstraint[] = [];
  const repo: ConstraintRepository = {
    findActivePhrases: async () => [...phrases, ...added.filter((c) => c.active).map((c) => c.phrase)],
    async add(constraint) {
      if (constraint.phrase !== "" && added.some((c) => c.phrase === constraint.phrase)) return "exists";
      added.push(constraint);
      return "added";
    },
    findAll: notUsed,
    setActive: notUsed,
  };
  return { repo, added };
}

const contact = (id: number, email: string, postIds: number[], status: ContactStatus = "new"): StoredContact => ({
  id,
  contact: Contact.create({ email, status }),
  posts: postIds.map((postId) => ({ id: postId, url: null })),
  updatedAt: now,
});

const post = (id: number, body: string, aiRemote: boolean | null = null): StoredPost => ({
  id,
  aiRemote,
  post: Post.create({ source: "linkedin", externalId: `urn:${id}`, authorName: "Jane Doe", body }),
});

const englishPost = (id: number, extra = "") => post(id, `We are hiring a .NET developer for our team, remote. Post ${id}. ${extra}`);

/** An unsent draft written earlier; without a fingerprint, like those from before spec 017. */
const oldDraft = (id: number, contactId: number, fingerprint?: string): Draft => ({
  id,
  contactId,
  contactName: null,
  posts: [],
  to: "a@acme.io",
  subject: "Old",
  body: "Old body",
  language: "en",
  warnings: [],
  ...(fingerprint ? { fingerprint } : {}),
});

function run(options: {
  contacts: StoredContact[];
  posts: StoredPost[];
  replies: (WrittenEmail | Error)[];
  profile?: ProfileSource;
  /** Other contacts the database knows, such as ones e-mailed earlier (spec 015). */
  history?: OutreachFact[];
  sameCompanyDays?: number;
  drafts?: Draft[];
  /** Active blocking phrases. */
  phrases?: string[];
  resume?: string;
}) {
  const contacts = fakeContacts(options.contacts, options.history, options.drafts);
  const posts = fakePosts(options.posts);
  const constraints = fakeConstraints(options.phrases ?? []);
  const writer = fakeWriter(options.replies);
  const log = fakeLogger();
  const profiles = options.profile ?? { load: async () => profileText };
  const prepare = new PrepareDrafts(
    contacts.repo,
    posts.repo,
    constraints.repo,
    profiles,
    writer.writer,
    log.logger,
    () => now,
    options.resume,
    options.sameCompanyDays,
  );
  return { prepare, contacts, posts, constraints, writer, log };
}

test("drafts with the post's language and appends the signature", async () => {
  const portuguese = post(1, "Hiring: desenvolvedor .NET, remote. Estamos contratando, você vai trabalhar com nossa equipe. CV para JOBS@acme.io");
  const reply = { ...good, body: `${words(78)} remoto sucesso` };
  const { prepare, contacts, writer } = run({ contacts: [contact(1, "jobs@acme.io", [1])], posts: [portuguese], replies: [reply] });

  await prepare.execute();

  const fingerprint = contacts.drafts[0]?.[2].fingerprint;
  assert.deepEqual(contacts.drafts, [
    [1, { to: "jobs@acme.io", subject: reply.subject, body: `${reply.body}\n\n${signature}` }, { language: "pt", warnings: [], fingerprint }, now],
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
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@beta.io", [2])],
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
  assert.ok(log.entries.some((e) => e.level === "warn" && e.message === "Contact without a qualifying post, no draft"));
});

test("a contact whose only post is no longer a job offer is not drafted", async () => {
  const seeker = post(1, "I'm open to new opportunities! Remote contract roles, 11+ years of experience. Reach me at jobs@acme.io");
  const { prepare, contacts, writer } = run({ contacts: [contact(1, "jobs@acme.io", [1])], posts: [seeker], replies: [] });

  const summary = await prepare.execute();

  assert.equal(summary.withoutPost, 1);
  assert.equal(summary.blockedByRule, 1);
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

const earlier = (id: number, email: string, status: OutreachFact["status"], daysAgo: number | null): OutreachFact => ({
  id,
  email,
  status,
  emailedAt: daysAgo === null ? null : new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000),
  hasOutbox: status !== "new",
});

test("a contact whose mailbox was already e-mailed is skipped without an AI call and stays new", async () => {
  const { prepare, contacts, writer, log } = run({
    contacts: [contact(5, "anna.k+jobs@gmail.com", [1])],
    posts: [englishPost(1)],
    replies: [],
    history: [earlier(2, "annak@googlemail.com", "emailed", 3)],
  });

  const summary = await prepare.execute();

  assert.equal(summary.skippedRepeat, 1);
  assert.equal(summary.drafted, 0);
  assert.equal(writer.prompts.length, 0);
  assert.equal(contacts.drafts.length, 0);
  const skip = log.entries.find((e) => e.message === "Skipped: already e-mailed");
  assert.equal(skip?.level, "info");
  assert.deepEqual(skip?.fields, { contactId: 5, otherContactId: 2, date: "2026-11-15" });
});

test("three new contacts at one company give one draft and two skips", async () => {
  const { prepare, contacts, log } = run({
    contacts: [contact(1, "a@epsoft.io", [1]), contact(2, "b@epsoft.io", [2]), contact(3, "c@epsoft.io", [3])],
    posts: [englishPost(1), englishPost(2), englishPost(3)],
    replies: [good],
  });

  const summary = await prepare.execute();

  assert.deepEqual(contacts.drafts.map((d) => d[0]), [1]);
  assert.equal(summary.skippedRepeat, 2);
  const skips = log.entries.filter((e) => e.message === "Skipped: same company in the queue");
  assert.deepEqual(skips.map((e) => [e.fields?.contactId, e.fields?.otherContactId]), [[2, 1], [3, 1]]);
});

test("a company e-mailed inside the cool-down is skipped, and drafted once it has passed", async () => {
  const base = { contacts: [contact(5, "b@acme.io", [1])] };

  const recent = run({ ...base, posts: [englishPost(1)], replies: [], history: [earlier(2, "a@acme.io", "emailed", 10)] });
  assert.equal((await recent.prepare.execute()).skippedRepeat, 1);
  assert.equal(recent.contacts.drafts.length, 0);

  const old = run({ ...base, posts: [englishPost(1)], replies: [good], history: [earlier(2, "a@acme.io", "emailed", 31)] });
  assert.equal((await old.prepare.execute()).drafted, 1);
});

test("a colleague waiting in review blocks the company in a later run", async () => {
  const { prepare, contacts } = run({
    contacts: [contact(5, "b@acme.io", [1])],
    posts: [englishPost(1)],
    replies: [],
    history: [earlier(2, "a@acme.io", "drafted", null)],
  });

  assert.equal((await prepare.execute()).skippedRepeat, 1);
  assert.equal(contacts.drafts.length, 0);
});

test("two contacts at a free-mail provider are both drafted", async () => {
  const { prepare, contacts } = run({
    contacts: [contact(1, "a@gmail.com", [1]), contact(2, "b@gmail.com", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, good],
  });

  assert.equal((await prepare.execute()).skippedRepeat, 0);
  assert.equal(contacts.drafts.length, 2);
});

test("0 days turns the company check off but keeps the mailbox check", async () => {
  const company = run({
    contacts: [contact(5, "b@acme.io", [1])],
    posts: [englishPost(1)],
    replies: [good],
    history: [earlier(2, "a@acme.io", "emailed", 1)],
    sameCompanyDays: 0,
  });
  assert.equal((await company.prepare.execute()).drafted, 1);

  const mailbox = run({
    contacts: [contact(5, "a@acme.io", [1])],
    posts: [englishPost(1)],
    replies: [],
    history: [earlier(2, "a@acme.io", "emailed", 1)],
    sameCompanyDays: 0,
  });
  assert.equal((await mailbox.prepare.execute()).skippedRepeat, 1);
});

/** A summary with every count at zero, changed by `counts`. */
const summaryOf = (counts: Record<string, number>) => ({
  drafted: 0,
  rewritten: 0,
  cancelled: 0,
  unchanged: 0,
  withWarnings: 0,
  withoutPost: 0,
  skippedRepeat: 0,
  blockedByRule: 0,
  notRemote: 0,
  phrasesAdded: 0,
  inputTokens: 0,
  outputTokens: 0,
  ...counts,
});

test("sums tokens and logs the summary", async () => {
  const { prepare, log } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@beta.io", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, good],
  });

  const summary = await prepare.execute();

  assert.deepEqual(summary, summaryOf({ drafted: 2, inputTokens: 2000, outputTokens: 400 }));
  const info = log.entries.filter((e) => e.level === "info" && e.message === "Drafts prepared");
  assert.equal(info.length, 1);
  assert.deepEqual(info[0]?.fields, { ...summary });
});

test("a stopped run still logs what it drafted and spent", async () => {
  const { prepare, log } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@beta.io", [2])],
    posts: [englishPost(1), englishPost(2)],
    replies: [good, new Error("boom")],
  });

  await assert.rejects(prepare.execute());

  const stopped = log.entries.filter((e) => e.level === "warn" && e.message === "Drafting stopped");
  assert.deepEqual(stopped.map((e) => e.fields), [summaryOf({ drafted: 1, inputTokens: 1000, outputTokens: 200 })]);
});

// Spec 017: the remote rule, the AI's verdict, and unsent drafts.
const onsite: WrittenEmail = { ...good, fullyRemote: false, blockingPhrase: "5 days at the client", subject: "", body: "" };
const clientPost = (id: number) => englishPost(id, "5 days at the client.");
const signedBody = `${good.body}\n\n${signature}`;

test("a post the table rejects costs no AI call, for a new contact or an unsent draft", async () => {
  const { prepare, contacts, writer, log } = run({
    contacts: [contact(5, "b@beta.io", [1, 2]), contact(6, "a@acme.io", [3], "drafted")],
    posts: [
      englishPost(1, "At the client site."),
      post(2, "We are hiring a .NET developer, remote. Post 2.", false),
      post(3, "We are hiring a .NET developer for our office. Location: Noida."),
    ],
    drafts: [oldDraft(1, 6)],
    phrases: ["client site"],
    replies: [],
  });

  const summary = await prepare.execute();

  assert.equal(writer.prompts.length, 0);
  assert.deepEqual([summary.blockedByRule, summary.cancelled, summary.withoutPost], [3, 1, 1]);
  assert.deepEqual(contacts.cancels, [[1, "no qualifying post", now]]);
  assert.deepEqual(
    log.entries.filter((e) => e.message === "Post not sent to the AI").map((e) => e.fields?.reason),
    ["no remote mention", 'blocked by "client site"', "judged not remote earlier"],
  );
});

test("a not-remote verdict writes no draft and teaches a phrase", async () => {
  const { prepare, contacts, posts, constraints, writer } = run({
    contacts: [contact(1, "a@acme.io", [1])],
    posts: [clientPost(1)],
    replies: [onsite],
  });

  const summary = await prepare.execute();

  assert.equal(contacts.drafts.length, 0);
  assert.deepEqual(posts.verdicts, [[1, false]]);
  assert.deepEqual(constraints.added, [{ phrase: "5 days at the client", source: "ai", active: true, postId: 1, note: null }]);
  assert.deepEqual([summary.notRemote, summary.phrasesAdded, summary.withoutPost, summary.inputTokens], [1, 1, 1, 1000]);

  await prepare.execute();
  assert.equal(writer.prompts.length, 1);
});

test("a learned phrase stops a later post in the same run without a call", async () => {
  const { prepare, writer } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@beta.io", [2])],
    posts: [clientPost(1), clientPost(2)],
    replies: [onsite],
  });

  const summary = await prepare.execute();

  assert.equal(writer.prompts.length, 1);
  assert.equal(summary.blockedByRule, 1);
});

test("the contact's next qualifying post is tried", async () => {
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "a@acme.io", [1, 2])],
    posts: [clientPost(1), englishPost(2)],
    replies: [onsite, good],
  });

  await prepare.execute();

  assert.equal(contacts.drafts.length, 1);
  assert.ok(writer.prompts[1]?.user.includes("Post 2."));
});

test("a phrase that fails a check is added turned off", async () => {
  const { prepare, constraints } = run({
    contacts: [contact(1, "a@acme.io", [1])],
    posts: [clientPost(1)],
    replies: [{ ...onsite, blockingPhrase: "client" }],
  });

  const summary = await prepare.execute();

  assert.equal(constraints.added[0]?.active, false);
  assert.equal(summary.phrasesAdded, 0);
});

test("a phrase that a post accepted in this run uses is added turned off", async () => {
  const { prepare, constraints } = run({
    contacts: [contact(1, "a@acme.io", [1]), contact(2, "b@beta.io", [2])],
    posts: [englishPost(1, "Join our remote teams."), englishPost(2, "Support remote teams from the office.")],
    replies: [good, { ...onsite, blockingPhrase: "remote teams" }],
  });

  await prepare.execute();

  assert.deepEqual([constraints.added[0]?.active, constraints.added[0]?.note], [false, "found in a post judged remote"]);
});

test("an accepted post is recorded and the draft keeps its fingerprint", async () => {
  const { prepare, contacts, posts } = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [good] });

  await prepare.execute();

  assert.deepEqual(posts.verdicts, [[1, true]]);
  assert.match(contacts.drafts[0]?.[2].fingerprint ?? "", /^[0-9a-f]{64}$/);
});

/** The fingerprint a first draft of post 1 gets with the default inputs. */
async function firstFingerprint(): Promise<string> {
  const first = run({ contacts: [contact(1, "a@acme.io", [1])], posts: [englishPost(1)], replies: [good] });
  await first.prepare.execute();
  return first.contacts.drafts[0]![2].fingerprint!;
}

test("an unchanged draft makes no AI call", async () => {
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "a@acme.io", [1], "drafted")],
    posts: [englishPost(1)],
    drafts: [oldDraft(7, 1, await firstFingerprint())],
    replies: [],
  });

  const summary = await prepare.execute();

  assert.equal(summary.unchanged, 1);
  assert.equal(writer.prompts.length, 0);
  assert.deepEqual([contacts.rewrites, contacts.cancels, contacts.drafts], [[], [], []]);
});

const CHANGES = {
  post: () => ({ posts: [englishPost(1, "Changed.")] }),
  profile: () => ({ profile: { load: async () => profileText.replace("C#, .NET, Azure", "C#") } }),
  signature: () => ({ profile: { load: async () => profileText.replace(signature, "Alex") } }),
  resume: () => ({ resume: "JVBERg==" }),
  "missing fingerprint": () => ({ drafts: [oldDraft(7, 1)] }),
};

for (const [name, change] of Object.entries(CHANGES)) {
  test(`a changed input rewrites the draft once: ${name}`, async () => {
    const { prepare, contacts, writer } = run({
      contacts: [contact(1, "a@acme.io", [1], "drafted")],
      posts: [englishPost(1)],
      drafts: [oldDraft(7, 1, await firstFingerprint())],
      replies: [good],
      ...change(),
    });

    const summary = await prepare.execute();

    assert.equal(writer.prompts.length, 1);
    assert.deepEqual([summary.rewritten, summary.drafted], [1, 0]);
    assert.equal(contacts.drafts.length, 0);
    const [id, content] = contacts.rewrites[0]!;
    assert.equal(id, 7);
    assert.equal(content.subject, good.subject);
    assert.equal(content.body, name === "signature" ? `${good.body}\n\nAlex` : signedBody);

    await prepare.execute();
    assert.equal(writer.prompts.length, 1);
  });
}

test("a rewrite skips the repeat checks", async () => {
  const { prepare } = run({
    contacts: [contact(1, "a@acme.io", [1], "drafted")],
    posts: [englishPost(1)],
    drafts: [oldDraft(7, 1)],
    history: [earlier(2, "b@acme.io", "emailed", 1)],
    replies: [good],
  });

  assert.equal((await prepare.execute()).rewritten, 1);
});

test("a cancelled draft frees its company in the same run, and its contact waits for the next one", async () => {
  const { prepare, contacts } = run({
    contacts: [contact(1, "a@acme.io", [1], "drafted"), contact(2, "b@acme.io", [2])],
    posts: [post(1, "We are hiring a .NET developer. Location: Noida."), englishPost(2)],
    drafts: [oldDraft(7, 1)],
    replies: [good],
  });

  const summary = await prepare.execute();

  assert.deepEqual(contacts.cancels.map(([id]) => id), [7]);
  assert.deepEqual(contacts.drafts.map(([id]) => id), [2]);
  assert.deepEqual([summary.skippedRepeat, summary.withoutPost], [0, 0]);
});

test("a draft whose posts were deleted is cancelled", async () => {
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "a@acme.io", [], "drafted")],
    posts: [],
    drafts: [oldDraft(7, 1)],
    replies: [],
  });

  const summary = await prepare.execute();

  assert.deepEqual(contacts.cancels.map(([id]) => id), [7]);
  assert.equal(summary.cancelled, 1);
  assert.equal(writer.prompts.length, 0);
});

test("an AI error midway leaves the later drafts as they were", async () => {
  const { prepare, contacts } = run({
    contacts: [contact(1, "a@acme.io", [1], "drafted"), contact(2, "b@beta.io", [2], "drafted")],
    posts: [englishPost(1), englishPost(2)],
    drafts: [oldDraft(7, 1), oldDraft(8, 2)],
    replies: [good, new Error("boom")],
  });

  await assert.rejects(prepare.execute(), { message: "Contact #2: boom Run `pnpm start --mark 2 skipped` to move past it." });

  assert.deepEqual(contacts.rewrites.map(([id]) => id), [7]);
  assert.deepEqual(contacts.cancels, []);
});

test("a style rewrite's verdict is ignored", async () => {
  const { prepare, contacts, constraints } = run({
    contacts: [contact(1, "a@acme.io", [1])],
    posts: [englishPost(1)],
    replies: [dashed, { ...good, fullyRemote: false }],
  });

  await prepare.execute();

  assert.equal(contacts.drafts.length, 1);
  assert.deepEqual(constraints.added, []);
});

for (const empty of [{ subject: "", body: "" }, { subject: "S", body: "" }, { subject: "", body: "B" }]) {
  test(`a style rewrite that comes back empty keeps the first e-mail (${JSON.stringify(empty)})`, async () => {
    const { prepare, contacts } = run({
      contacts: [contact(1, "a@acme.io", [1])],
      posts: [englishPost(1)],
      replies: [dashed, { ...good, fullyRemote: false, ...empty }],
    });

    await prepare.execute();

    const [, content, meta] = contacts.drafts[0]!;
    assert.equal(content.subject, dashed.subject);
    assert.ok(content.body.startsWith(dashed.body));
    assert.equal(meta.warnings.length, 1);
  });
}

test("executeFor drafts from the given post only", async () => {
  const { prepare, contacts, writer } = run({
    contacts: [contact(1, "jobs@acme.io", [1, 2]), contact(2, "hr@other.io", [3])],
    posts: [englishPost(1), englishPost(2), englishPost(3)],
    replies: [good],
  });

  assert.deepEqual(await prepare.executeFor(1, 2), { kind: "drafted" });

  assert.equal(writer.prompts.length, 1);
  assert.ok(writer.prompts[0]?.user.includes("Post 2."));
  assert.equal(contacts.drafts.length, 1);
});

test("executeFor skips a repeat without an AI call", async () => {
  const { prepare, writer } = run({
    contacts: [contact(1, "jobs@acme.io", [1])],
    posts: [englishPost(1)],
    replies: [],
    history: [earlier(9, "jobs@acme.io", "emailed", 3)],
  });

  assert.deepEqual(await prepare.executeFor(1, 1), { kind: "repeat", reason: "already e-mailed", otherContactId: 9 });
  assert.equal(writer.prompts.length, 0);
});

test("executeFor rejects a blocked post without an AI call", async () => {
  const { prepare, writer } = run({
    contacts: [contact(1, "jobs@acme.io", [1])],
    posts: [englishPost(1, "on site")],
    replies: [],
    phrases: ["on site"],
  });

  assert.equal((await prepare.executeFor(1, 1)).kind, "rejected");
  assert.equal(writer.prompts.length, 0);
});

test("executeFor reports the AI's not-remote verdict", async () => {
  const { prepare, contacts } = run({ contacts: [contact(1, "jobs@acme.io", [1])], posts: [clientPost(1)], replies: [onsite] });

  assert.deepEqual(await prepare.executeFor(1, 1), { kind: "rejected", reason: "judged not remote" });
  assert.equal(contacts.drafts.length, 0);
});
