import { test } from "node:test";
import assert from "node:assert/strict";
import { Post } from "../domain/Post.js";
import type { SearchQuery } from "../domain/SearchQuery.js";
import { CapturePosts } from "./CapturePosts.js";
import type { LogFields, Logger } from "./Logger.js";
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

  const summary = await new CapturePosts(page, repo, fakeLogger().logger).execute("  react remote ");

  assert.equal(opened[0]?.keywords, "react remote");
  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a", "b"]);
  assert.deepEqual(summary, { found: 2, notJobOffers: 0, saved: 2, duplicates: 0 });
});

test("counts posts the repository already has as duplicates", async () => {
  const repo = fakeRepository();
  await repo.save(post("a"));

  const summary = await new CapturePosts(fakeSearchPage([post("a"), post("b")]).page, repo, fakeLogger().logger).execute("react");

  assert.deepEqual(summary, { found: 2, notJobOffers: 0, saved: 1, duplicates: 1 });
});

test("does not open the page when keywords are empty", async () => {
  const { page, opened } = fakeSearchPage([]);

  await assert.rejects(new CapturePosts(page, fakeRepository(), fakeLogger().logger).execute("   "));
  assert.equal(opened.length, 0);
});

test("logs each post's result at debug level", async () => {
  const repo = fakeRepository();
  await repo.save(post("a"));
  const { logger, entries } = fakeLogger();

  await new CapturePosts(fakeSearchPage([post("a"), post("b")]).page, repo, logger).execute("react");

  assert.deepEqual(
    entries.map((e) => [e.level, e.message, e.fields?.externalId]),
    [
      ["debug", "Duplicate post", "a"],
      ["debug", "Saved post", "b"],
    ],
  );
});

test("discards posts that are not job offers, without saving them", async () => {
  const repo = fakeRepository();

  const summary = await new CapturePosts(fakeSearchPage([post("a"), article("x")]).page, repo, fakeLogger().logger).execute("react");

  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a"]);
  assert.deepEqual(summary, { found: 2, notJobOffers: 1, saved: 1, duplicates: 0 });
});

test("logs each discarded post with what is needed to spot a missed offer", async () => {
  const { logger, entries } = fakeLogger();

  await new CapturePosts(fakeSearchPage([article("x")]).page, fakeRepository(), logger).execute("react");

  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.level, "debug");
  assert.equal(entries[0]?.message, "Discarded post: not a job offer");
  assert.equal(entries[0]?.fields?.externalId, "x");
  assert.equal(entries[0]?.fields?.signals, "");
  assert.equal(entries[0]?.fields?.preview, "Read every contract clause before signing (x).");
});
