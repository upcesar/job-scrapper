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

const post = (externalId: string) => Post.create({ source: "linkedin", externalId, body: `Job ${externalId}` });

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
    async findAll() {
      return saved;
    },
    async removeNearDuplicates() {
      return [];
    },
    async reclassify() {
      return { total: saved.length, jobOffers: 0 };
    },
  };
}

test("opens the search with a validated query and saves the collected posts", async () => {
  const { page, opened } = fakeSearchPage([post("a"), post("b")]);
  const repo = fakeRepository();

  const summary = await new CapturePosts(page, repo, fakeLogger().logger).execute("  react remote ");

  assert.equal(opened[0]?.keywords, "react remote");
  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a", "b"]);
  assert.deepEqual(summary, { found: 2, saved: 2, duplicates: 0, savedJobOffers: 0 });
});

test("counts posts the repository already has as duplicates", async () => {
  const repo = fakeRepository();
  await repo.save(post("a"));

  const summary = await new CapturePosts(fakeSearchPage([post("a"), post("b")]).page, repo, fakeLogger().logger).execute("react");

  assert.deepEqual(summary, { found: 2, saved: 1, duplicates: 1, savedJobOffers: 0 });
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

test("counts saved posts that are job offers", async () => {
  const offer = Post.create({ source: "linkedin", externalId: "o", body: "Hiring: .NET dev. Location: Remote. C2C." });

  const summary = await new CapturePosts(fakeSearchPage([offer, post("b")]).page, fakeRepository(), fakeLogger().logger).execute("react");

  assert.equal(summary.savedJobOffers, 1);
});
