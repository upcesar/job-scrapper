import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Contact } from "../../domain/Contact.js";
import { Post } from "../../domain/Post.js";
import { SqliteContactRepository } from "./SqliteContactRepository.js";
import { SqlitePostRepository } from "./SqlitePostRepository.js";

const at = new Date("2026-11-18T10:00:00.000Z");
const at2 = new Date("2026-11-19T09:30:00.000Z");

const jobPost = (n: number) =>
  Post.create({
    source: "linkedin",
    externalId: `urn:${n}`,
    postUrl: `https://example.com/post/${n}`,
    body: `Hiring: .NET developer number ${n}. Location: Remote. Send your CV to jobs@acme.io`,
  });

/** Contacts and posts share one database file, as in the app. Two :memory: connections would not share tables. */
async function setup(posts = 2) {
  const path = join(mkdtempSync(join(tmpdir(), "contacts-")), "posts.db");
  const postRepo = new SqlitePostRepository(path);
  for (let n = 1; n <= posts; n++) await postRepo.save(jobPost(n));
  return { postRepo, contacts: new SqliteContactRepository(path) };
}

const jane = () => Contact.create({ email: "jobs@acme.io", name: "Jane" });

test("link creates a contact, links the post and records the creation", async () => {
  const { contacts } = await setup();

  assert.equal(await contacts.link(jane(), 1, at), "created");

  const stored = await contacts.findById(1);
  assert.equal(stored?.contact.status, "new");
  assert.equal(stored?.contact.name, "Jane");
  assert.deepEqual(stored?.posts, [{ id: 1, url: "https://example.com/post/1" }]);
  assert.deepEqual(await contacts.history(1), [{ from: null, to: "new", note: "from post #1", at }]);
});

test("the same address from another post is linked to the same contact", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);

  assert.equal(await contacts.link(Contact.create({ email: "JOBS@acme.io" }), 2, at), "linked");

  const all = await contacts.findAll();
  assert.equal(all.length, 1);
  assert.deepEqual(all[0]?.posts.map((p) => p.id), [1, 2]);
});

test("linking the same post again changes nothing", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);

  assert.equal(await contacts.link(jane(), 1, at), "known");
  assert.equal((await contacts.history(1)).length, 1);
});

test("linking keeps the stored status", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);
  await contacts.changeStatus(1, "new", "do_not_contact", null, at);

  assert.equal(await contacts.link(jane(), 2, at), "linked");
  assert.equal((await contacts.findById(1))?.contact.status, "do_not_contact");
});

test("changeStatus updates the status and appends an event", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);

  await contacts.changeStatus(1, "new", "emailed", "sent by hand", at2);

  const stored = await contacts.findById(1);
  assert.equal(stored?.contact.status, "emailed");
  assert.deepEqual(stored?.updatedAt, at2);
  assert.deepEqual((await contacts.history(1)).at(-1), { from: "new", to: "emailed", note: "sent by hand", at: at2 });
});

test("changeStatus from a stale status throws and writes nothing", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);

  await assert.rejects(contacts.changeStatus(1, "drafted", "queued", null, at), { message: "Contact 1 is not drafted." });
  assert.equal((await contacts.history(1)).length, 1);
  assert.equal((await contacts.findById(1))?.contact.status, "new");
});

test("findAll filters by status", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);
  await contacts.link(Contact.create({ email: "hr@other.io" }), 2, at);
  await contacts.changeStatus(2, "new", "emailed", null, at);

  assert.deepEqual((await contacts.findAll("emailed")).map((c) => c.contact.email), ["hr@other.io"]);
});

test("a deleted post is unlinked, so a new post reusing its id is not attached", async () => {
  const { postRepo, contacts } = await setup();
  // A post the job-offer rule rejects gets the newest id (3), is linked, then removed.
  await postRepo.save(Post.create({ source: "linkedin", externalId: "urn:legal", body: "Read every contract clause." }));
  await contacts.link(jane(), 3, at);
  await postRepo.removeNonJobOffers();

  await postRepo.save(jobPost(4)); // SQLite hands out id 3 again
  assert.deepEqual((await postRepo.findAllWithIds()).map((s) => s.id), [1, 2, 3]);
  assert.deepEqual((await contacts.findById(1))?.posts, []);
});

test("findById returns null for an unknown id", async () => {
  const { contacts } = await setup();

  assert.equal(await contacts.findById(99), null);
});

test("findAllWithIds lists posts oldest first", async () => {
  const { postRepo } = await setup();

  const stored = await postRepo.findAllWithIds();
  assert.deepEqual(stored.map((s) => s.id), [1, 2]);
  assert.deepEqual(stored.map((s) => s.post.externalId), ["urn:1", "urn:2"]);
});
