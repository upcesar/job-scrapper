import { test } from "node:test";
import assert from "node:assert/strict";
import { Post } from "../../domain/Post.js";
import { SqlitePostRepository } from "./SqlitePostRepository.js";

// Longer than the 200-character fingerprint, so a trailing line can differ.
const jobText =
  "NEW FREELANCE OPPORTUNITY: Software Developer (C#/.NET). Remote. 12 month contract. " +
  "A professional services business needs a mid level developer for its technology delivery team. " +
  "You'll build services and front ends that connect legacy systems to modern platforms.";

const dotnet = Post.create({
  source: "linkedin",
  externalId: "urn:1",
  authorName: "Joshua W.",
  body: jobText,
  postedAt: new Date("2026-11-16T10:00:00Z"),
  reactions: 170,
});

test("saves a post and finds it by keyword", async () => {
  const repo = new SqlitePostRepository(":memory:");

  assert.equal(await repo.save(dotnet), "saved");

  const [found, ...rest] = await repo.search("freelance");
  assert.equal(rest.length, 0);
  assert.equal(found?.externalId, "urn:1");
  assert.equal(found?.authorName, "Joshua W.");
  assert.equal(found?.reactions, 170);
  assert.equal(found?.postedAt?.toISOString(), "2026-11-16T10:00:00.000Z");
});

test("search ignores posts that do not match", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:9", body: "Senior Rust engineer, onsite" }));

  assert.deepEqual((await repo.search("rust")).map((p) => p.externalId), ["urn:9"]);
  assert.deepEqual(await repo.search("kubernetes"), []);
});

test("search finds by author name", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);

  assert.equal((await repo.search("Joshua")).length, 1);
});

test("same source and external id is stored once", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);

  const again = Post.create({ source: "linkedin", externalId: "urn:1", body: "Completely different text" });
  assert.equal(await repo.save(again), "duplicate");
  assert.deepEqual(await repo.search("different"), []);
});

test("recruiter and company copies with the same opening text are stored once", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);

  const companyCopy = Post.create({
    source: "linkedin",
    externalId: "urn:2",
    authorName: "Turnkey Technology Search",
    body: jobText + " Message here or email me: Josh@TurnkeyTechnologySearch.com",
  });

  assert.equal(await repo.save(companyCopy), "duplicate");
  assert.equal((await repo.search("freelance")).length, 1);
});

test("a rejected duplicate does not leave a search entry behind", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:1", body: "ghostword text" }));

  assert.deepEqual(await repo.search("ghostword"), []);
});

test("special characters in the search do not break the query", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);

  for (const input of ['"', "C#/.NET", "a AND (b", "*", "NEAR("]) {
    await assert.doesNotReject(repo.search(input), input);
  }
});

test("findAll returns every stored post, newest first", async () => {
  const repo = new SqlitePostRepository(":memory:");
  await repo.save(dotnet);
  await repo.save(
    Post.create({ source: "linkedin", externalId: "urn:9", body: "Senior Rust engineer", authorUrl: "https://www.linkedin.com/in/x/" }),
  );

  const all = await repo.findAll();

  assert.deepEqual(all.map((p) => p.externalId), ["urn:9", "urn:1"]);
  assert.equal(all[0]?.authorUrl, "https://www.linkedin.com/in/x/");
});

test("findAll on an empty database returns nothing", async () => {
  assert.deepEqual(await new SqlitePostRepository(":memory:").findAll(), []);
});
