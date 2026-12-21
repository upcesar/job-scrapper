import { test } from "node:test";
import assert from "node:assert/strict";
import { Post } from "../domain/Post.js";
import type { SearchQuery } from "../domain/SearchQuery.js";
import { CapturePosts } from "./CapturePosts.js";
import type { LogFields, Logger } from "./Logger.js";
import type { ConstraintRepository } from "./ConstraintRepository.js";
import type { PostRepository } from "./PostRepository.js";
import type { SearchPage } from "./SearchPage.js";

function fakeLogger() {
  const entries: { level: string; message: string; fields?: LogFields }[] = [];
  const at = (level: string) => (message: string, fields?: LogFields) => void entries.push({ level, message, fields });
  const logger: Logger = { debug: at("debug"), info: at("info"), warn: at("warn"), error: at("error") };
  return { logger, entries };
}

/** A post the job-offer rule accepts (spec 006). */
const post = (externalId: string) =>
  Post.create({ source: "linkedin", externalId, body: `Hiring: .NET developer ${externalId}. Location: Remote.` });
/** A post the job-offer rule rejects. */
const article = (externalId: string) =>
  Post.create({ source: "linkedin", externalId, body: `Read every contract clause before signing (${externalId}).` });

function fakeSearchPage(posts: Post[]) {
  const opened: SearchQuery[] = [];
  const page: SearchPage = {
    async open(query) {
      opened.push(query);
    },
    async collectPosts() {
      return posts;
    },
  };
  return { page, opened };
}

/** Treats any external id it has seen before as a duplicate. */
function fakeRepository(): PostRepository & { saved: Post[] } {
  const saved: Post[] = [];
  return {
    saved,
    findCopy: async () => null,
    async save(p) {
      if (saved.some((s) => s.externalId === p.externalId)) return "duplicate";
      saved.push(p);
      return "saved";
    },
    async search() {
      return [];
    },
    async findAllWithIds() {
      return [];
    },
    async findById() {
      return null;
    },
    async setAiRemote() {},
    async findAll() {
      return saved;
    },
    async removeNearDuplicates() {
      return [];
    },
    async reclassify() {
      return { total: saved.length, jobOffers: saved.length };
    },
    async removeNonJobOffers() {
      return [];
    },
  };
}

test("opens the search with a validated query and saves the collected posts", async () => {
  const { page, opened } = fakeSearchPage([post("a"), post("b")]);
  const repo = fakeRepository();

  const summary = await new CapturePosts(page, repo, noPhrases, fakeLogger().logger).execute("  react remote ");

  assert.equal(opened[0]?.keywords, "react remote");
  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a", "b"]);
  assert.deepEqual(summary, { found: 2, notJobOffers: 0, notRemote: 0, saved: 2, duplicates: 0 });
});

test("counts posts the repository already has as duplicates", async () => {
  const repo = fakeRepository();
  await repo.save(post("a"));

  const summary = await new CapturePosts(fakeSearchPage([post("a"), post("b")]).page, repo, noPhrases, fakeLogger().logger).execute("react");

  assert.deepEqual(summary, { found: 2, notJobOffers: 0, notRemote: 0, saved: 1, duplicates: 1 });
});

test("does not open the page when keywords are empty", async () => {
  const { page, opened } = fakeSearchPage([]);

  await assert.rejects(new CapturePosts(page, fakeRepository(), noPhrases, fakeLogger().logger).execute("   "));
  assert.equal(opened.length, 0);
});

test("logs each saved or duplicate post at info level", async () => {
  const repo = fakeRepository();
  await repo.save(post("a"));
  const { logger, entries } = fakeLogger();

  await new CapturePosts(fakeSearchPage([post("a"), post("b")]).page, repo, noPhrases, logger).execute("react");

  assert.deepEqual(
    entries.map((e) => [e.level, e.message]),
    [
      ["info", "Posts collected, checking each one"],
      ["info", "Post duplicate"],
      ["info", "Post saved"],
    ],
  );
});

test("discards posts that are not job offers, without saving them", async () => {
  const repo = fakeRepository();

  const summary = await new CapturePosts(fakeSearchPage([post("a"), article("x")]).page, repo, noPhrases, fakeLogger().logger).execute("react");

  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a"]);
  assert.deepEqual(summary, { found: 2, notJobOffers: 1, notRemote: 0, saved: 1, duplicates: 0 });
});

test("logs every post with only its owner, date and first four words", async () => {
  const { logger, entries } = fakeLogger();
  const dated = Post.create({
    source: "linkedin",
    externalId: "d",
    body: "Hiring: .NET developer for our team. Location: Remote.",
    authorName: "Jane Doe",
    postedAt: new Date("2026-11-20T10:00:00Z"),
  });

  await new CapturePosts(fakeSearchPage([dated, article("x")]).page, fakeRepository(), noPhrases, logger).execute("react");

  const posts = entries.filter((e) => e.message.startsWith("Post "));
  assert.deepEqual(
    posts.map((e) => [e.level, e.message, e.fields]),
    [
      ["info", "Post saved", { author: "Jane Doe", postedAt: "2026-11-20", preview: "Hiring: .NET developer for..." }],
      ["info", "Post discarded: not a job offer", { author: null, postedAt: "unknown", preview: "Read every contract clause..." }],
    ],
  );
});

const noPhrases = fakeConstraints([]);

function fakeConstraints(phrases: string[]): ConstraintRepository {
  return { findActivePhrases: async () => phrases } as unknown as ConstraintRepository;
}

test("discards offers that are not remote and says why", async () => {
  const onsite = Post.create({ source: "linkedin", externalId: "o", body: "Hiring: .NET developer. Location: Onsite." });
  const partly = Post.create({ source: "linkedin", externalId: "p", body: "Hiring: .NET developer. Location: 90% Remote." });
  const repo = fakeRepository();
  const { logger, entries } = fakeLogger();
  const page = fakeSearchPage([post("a"), onsite, partly, article("x")]).page;

  const summary = await new CapturePosts(page, repo, fakeConstraints(["90% remote"]), logger).execute("react");

  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a"]);
  assert.deepEqual(summary, { found: 4, notJobOffers: 1, notRemote: 2, saved: 1, duplicates: 0 });
  assert.deepEqual(
    entries.filter((e) => e.message === "Post discarded: not remote").map((e) => e.fields?.reason),
    ["no remote mention", 'blocked by "90% remote"'],
  );
});
