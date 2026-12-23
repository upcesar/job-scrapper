import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { Post } from "../../domain/Post.js";
import { PrismaPostRepository, insertPost } from "./PrismaPostRepository.js";
import { tempDatabase } from "./testDatabase.js";

async function newRepo() {
  return (await withDb()).repo;
}

/** A repository on a fresh database, plus the file path and client for tests that look at the stored rows. */
async function withDb() {
  const { path, prisma } = await tempDatabase();
  return { path, prisma, repo: new PrismaPostRepository(prisma) };
}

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
  const repo = await newRepo();

  assert.equal(await repo.save(dotnet), "saved");

  const [found, ...rest] = await repo.search("freelance");
  assert.equal(rest.length, 0);
  assert.equal(found?.externalId, "urn:1");
  assert.equal(found?.authorName, "Joshua W.");
  assert.equal(found?.reactions, 170);
  assert.equal(found?.postedAt?.toISOString(), "2026-11-16T10:00:00.000Z");
});

test("search ignores posts that do not match", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:9", body: "Senior Rust engineer, onsite" }));

  assert.deepEqual((await repo.search("rust")).map((p) => p.externalId), ["urn:9"]);
  assert.deepEqual(await repo.search("kubernetes"), []);
});

test("search finds by author name", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  assert.equal((await repo.search("Joshua")).length, 1);
});

test("same source and external id is stored once", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  const again = Post.create({ source: "linkedin", externalId: "urn:1", body: "Completely different text" });
  assert.equal(await repo.save(again), "duplicate");
  assert.deepEqual(await repo.search("different"), []);
});

test("recruiter and company copies with the same opening text are stored once", async () => {
  const repo = await newRepo();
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
  const repo = await newRepo();
  await repo.save(dotnet);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:1", body: "ghostword text" }));

  assert.deepEqual(await repo.search("ghostword"), []);
});

test("special characters in the search do not break the query", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  for (const input of ['"', "C#/.NET", "a AND (b", "*", "NEAR("]) {
    await assert.doesNotReject(repo.search(input), input);
  }
});

test("findAll returns every stored post, newest first", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);
  await repo.save(
    Post.create({ source: "linkedin", externalId: "urn:9", body: "Senior Rust engineer", authorUrl: "https://www.linkedin.com/in/x/" }),
  );

  const all = await repo.findAll();

  assert.deepEqual(all.map((p) => p.externalId), ["urn:9", "urn:1"]);
  assert.equal(all[0]?.authorUrl, "https://www.linkedin.com/in/x/");
});

test("findAll on an empty database returns nothing", async () => {
  assert.deepEqual(await (await newRepo()).findAll(), []);
});

// Reworded copy: differs inside the first 200 characters, so only the near-duplicate check catches it.
const rewordedJobText = jobText.replace("12 month contract", "long term contract");

test("a reworded copy is a duplicate", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  const copy = Post.create({ source: "linkedin", externalId: "urn:3", body: rewordedJobText });

  assert.equal(await repo.save(copy), "duplicate");
  assert.deepEqual((await repo.findAll()).map((p) => p.externalId), ["urn:1"]);
});

test("removeNearDuplicates keeps the earliest post and removes later copies everywhere", async () => {
  const { repo, prisma } = await withDb();
  await repo.save(dotnet);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:9", body: "Senior Rust engineer, onsite" }));
  // Simulate a copy stored before the near-duplicate check existed, by skipping the check in save().
  await prisma.$transaction((tx) => insertPost(tx, Post.create({ source: "linkedin", externalId: "urn:3", body: rewordedJobText })));

  const removed = await repo.removeNearDuplicates();

  assert.deepEqual(removed.map((p) => p.externalId), ["urn:3"]);
  assert.deepEqual((await repo.findAll()).map((p) => p.externalId).sort(), ["urn:1", "urn:9"]);
  assert.deepEqual((await repo.search("freelance")).map((p) => p.externalId), ["urn:1"]);
});

test("removeNearDuplicates removes nothing when there are no copies", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  assert.deepEqual(await repo.removeNearDuplicates(), []);
});

const offer = Post.create({
  source: "linkedin",
  externalId: "urn:offer",
  body: "We're hiring a .NET developer. Location: Remote. Type: Contract C2C. Email jobs@acme.io",
});

test("save stores the job-offer flag and signals", async () => {
  const { path, repo } = await withDb();
  await repo.save(offer);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:legal", body: "Read every contract clause before signing." }));

  const rows = new DatabaseSync(path).prepare("SELECT external_id, is_job_offer, job_signals FROM posts ORDER BY id").all();

  assert.deepEqual(
    rows.map((r) => ({ ...r })),
    [
      { external_id: "urn:offer", is_job_offer: 1, job_signals: "hiring,contract,work_mode,email" },
      { external_id: "urn:legal", is_job_offer: 0, job_signals: "" },
    ],
  );
});

test("reclassify recomputes every post and reports the totals", async () => {
  const repo = await newRepo();
  await repo.save(offer);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:legal", body: "Read every contract clause before signing." }));

  assert.deepEqual(await repo.reclassify(), { total: 2, jobOffers: 1 });
});

test("removeNonJobOffers deletes posts the rule rejects, from posts and search", async () => {
  const repo = await newRepo();
  await repo.save(offer);
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:legal", body: "Read every contract clause before signing." }));

  const removed = await repo.removeNonJobOffers();

  assert.deepEqual(removed.map((p) => p.externalId), ["urn:legal"]);
  assert.deepEqual((await repo.findAll()).map((p) => p.externalId), ["urn:offer"]);
  assert.deepEqual(await repo.search("clause"), []);
});

test("removeNonJobOffers keeps everything when all posts are offers", async () => {
  const repo = await newRepo();
  await repo.save(offer);

  assert.deepEqual(await repo.removeNonJobOffers(), []);
});

const portugueseBody =
  "Vaga: desenvolvedor .NET. Remoto. Estamos contratando desenvolvedor .NET. Você vai trabalhar com nossa equipe, vaga remota, experiência com Azure.";

test("stores the detected language", async () => {
  const { path, repo } = await withDb();
  await repo.save(Post.create({ source: "linkedin", externalId: "urn:pt", body: portugueseBody }));

  const row = new DatabaseSync(path).prepare("SELECT lang FROM posts").get();
  assert.deepEqual({ ...row }, { lang: "pt" });
});

test("a post starts unjudged and keeps the AI verdict", async () => {
  const repo = await newRepo();
  await repo.save(dotnet);

  assert.equal((await repo.findById(1))?.aiRemote, null);
  for (const verdict of [false, true, null]) {
    await repo.setAiRemote(1, verdict);
    assert.equal((await repo.findById(1))?.aiRemote, verdict);
    assert.equal((await repo.findAllWithIds())[0]?.aiRemote, verdict);
  }
});

test("findCopy finds the stored copy under another id, and null for a new post", async () => {
  const { prisma } = await tempDatabase();
  const posts = new PrismaPostRepository(prisma);
  const body = "Hiring a .NET developer. Location: Remote. Send your CV to jobs@acme.io";
  await posts.save(Post.create({ source: "linkedin", externalId: "a", body }));

  assert.equal((await posts.findCopy(Post.create({ source: "linkedin", externalId: "b", body })))?.id, 1);
  assert.equal((await posts.findCopy(Post.create({ source: "linkedin", externalId: "a", body: "Edited since" })))?.id, 1);
  assert.equal(await posts.findCopy(Post.create({ source: "linkedin", externalId: "c", body: "Another text" })), null);
});
