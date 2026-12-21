import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Contact } from "../../domain/Contact.js";
import { Post } from "../../domain/Post.js";
import { openDatabase } from "./database.js";
import { PrismaContactRepository } from "./PrismaContactRepository.js";
import { PrismaPostRepository } from "./PrismaPostRepository.js";
import { tempDatabase } from "./testDatabase.js";

const at = new Date("2026-11-18T10:00:00.000Z");
const at2 = new Date("2026-11-19T09:30:00.000Z");

const jobPost = (n: number) =>
  Post.create({
    source: "linkedin",
    externalId: `urn:${n}`,
    postUrl: `https://example.com/post/${n}`,
    body: `Hiring: .NET developer number ${n}. Location: Remote. Send your CV to jobs@acme.io`,
  });

/** Contacts and posts share one database file, as in the app. */
async function setup(posts = 2) {
  const { path, prisma } = await tempDatabase();
  const postRepo = new PrismaPostRepository(prisma);
  for (let n = 1; n <= posts; n++) await postRepo.save(jobPost(n));
  return { path, postRepo, contacts: new PrismaContactRepository(prisma) };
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

test("findByEmail finds a contact by its stored address and returns null for an unknown one", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);

  const found = await contacts.findByEmail(jane().email);

  assert.equal(found?.id, 1);
  assert.equal(found?.contact.email, jane().email);
  assert.equal(await contacts.findByEmail("nobody@example.com"), null);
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

test("deleting a post removes its link, so the id can never attach to an unrelated post", async () => {
  const { postRepo, contacts, path } = await setup();
  // A post the job-offer rule rejects gets the newest id (3), is linked, then removed.
  await postRepo.save(Post.create({ source: "linkedin", externalId: "urn:legal", body: "Read every contract clause." }));
  await contacts.link(jane(), 3, at);
  await postRepo.removeNonJobOffers();

  // The unlink_deleted_post trigger deleted the link row itself, not just hid it behind the join.
  const links = new DatabaseSync(path).prepare("SELECT COUNT(*) AS n FROM contact_posts").get() as { n: number };
  assert.equal(links.n, 0);
  await postRepo.save(jobPost(4)); // Prisma tables use AUTOINCREMENT, so this is id 4; the trigger covers older databases
  assert.deepEqual((await postRepo.findAllWithIds()).map((s) => s.id), [1, 2, 4]);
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

test("PostRepository.findById returns the post with its id, or null", async () => {
  const { postRepo } = await setup();

  const stored = await postRepo.findById(2);

  assert.equal(stored?.id, 2);
  assert.equal(stored?.post.externalId, "urn:2");
  assert.equal(await postRepo.findById(99), null);
});

test("findByPostId lists the contacts found in a post, ordered by id", async () => {
  const { contacts } = await setup();
  await contacts.link(Contact.create({ email: "b@acme.io", name: "Bea" }), 1, at);
  await contacts.link(Contact.create({ email: "a@acme.io" }), 1, at);
  await contacts.link(Contact.create({ email: "c@acme.io" }), 2, at);

  assert.deepEqual((await contacts.findByPostId(1)).map((found) => found.contact.email), ["b@acme.io", "a@acme.io"]);
  assert.deepEqual((await contacts.findByPostId(2)).map((found) => found.contact.email), ["c@acme.io"]);
  assert.deepEqual(await contacts.findByPostId(99), []);
});

test("findOutreachHistory gives each contact its status, live outbox flag and last e-mailed time", async () => {
  const { contacts } = await setup(3);
  await contacts.link(Contact.create({ email: "sent@acme.io" }), 1, at);
  await contacts.link(Contact.create({ email: "hand@acme.io" }), 2, at);
  await contacts.link(Contact.create({ email: "fresh@acme.io" }), 3, at);
  const id = await contacts.createDraft(1, { to: "sent@acme.io", subject: "S", body: "B" }, { language: "en", warnings: [] }, at);
  await contacts.approveDraft(id, { to: "sent@acme.io", subject: "S", body: "B" }, at);
  const claimed = await contacts.claimNext(at2, "<m1@test>");
  await contacts.markSent(claimed!.id, at2);
  await contacts.changeStatus(2, "new", "emailed", "by hand", at);

  const history = await contacts.findOutreachHistory();
  const byEmail = Object.fromEntries(history.map((fact) => [fact.email, fact]));

  assert.equal(byEmail["sent@acme.io"]?.status, "emailed");
  assert.equal(byEmail["sent@acme.io"]?.hasOutbox, true);
  assert.deepEqual(byEmail["sent@acme.io"]?.emailedAt, at2);
  assert.equal(byEmail["hand@acme.io"]?.hasOutbox, false);
  assert.deepEqual(byEmail["hand@acme.io"]?.emailedAt, at);
  assert.deepEqual(byEmail["fresh@acme.io"], { id: 3, email: "fresh@acme.io", status: "new", emailedAt: null, hasOutbox: false });
});

// Spec 009: outbox drafts.
const draft = { to: "jobs@acme.io", subject: "Hello", body: "Hi Jane" };
const meta = { language: "pt" as const, warnings: ["Remove emojis."] };

async function setupDraft() {
  const ctx = await setup();
  await ctx.contacts.link(jane(), 1, at);
  return ctx;
}

function outboxRow(path: string, id: number) {
  return { ...new DatabaseSync(path).prepare("SELECT * FROM outbox WHERE id = ?").get(id) };
}

test("createDraft stores a draft and moves the contact to drafted", async () => {
  const { contacts } = await setupDraft();

  assert.equal(await contacts.createDraft(1, draft, meta, at), 1);

  const posts = [{ id: 1, url: "https://example.com/post/1", body: jobPost(1).body }];
  assert.deepEqual(await contacts.findDrafts(), [{ id: 1, contactId: 1, contactName: "Jane", posts, ...draft, ...meta }]);
  assert.equal((await contacts.findById(1))?.contact.status, "drafted");
  assert.equal((await contacts.history(1)).at(-1)?.note, "draft #1");
});

test("findDrafts returns each post's text with its line breaks", async () => {
  const { postRepo, contacts } = await setup();
  const body = "Hiring: .NET developer.\n\nLocation: Remote.\nSend your CV to jobs@acme.io";
  await postRepo.save(Post.create({ source: "linkedin", externalId: "urn:lines", body }));
  await contacts.link(jane(), 3, at);
  await contacts.createDraft(1, draft, meta, at);

  assert.deepEqual((await contacts.findDrafts())[0]?.posts, [{ id: 3, url: null, body }]);
});

test("createDraft refuses a contact that is not new", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await assert.rejects(contacts.createDraft(1, draft, meta, at), { message: "Contact 1 is not new." });
  assert.equal((await contacts.findDrafts()).length, 1);
});

test("a draft without warnings reads back an empty list", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, { language: "en", warnings: [] }, at);

  assert.deepEqual((await contacts.findDrafts())[0]?.warnings, []);
});

test("approveDraft queues the approved text", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await contacts.approveDraft(1, { ...draft, subject: "Edited" }, at2);

  assert.deepEqual(await contacts.findDrafts(), []);
  assert.equal((await contacts.findById(1))?.contact.status, "queued");
  const row = outboxRow(path, 1);
  assert.equal(row.status, "pending");
  assert.equal(row.subject, "Edited");
  assert.equal(row.not_before, at2.toISOString());
  assert.equal(row.kind, "initial");
  assert.equal(row.message_id, null);
  assert.equal((await contacts.history(1)).at(-1)?.note, "approved draft #1");
});

test("approveDraft with a new address changes the contact's address", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await contacts.approveDraft(1, { ...draft, to: "hr@acme.io" }, at2);

  assert.equal((await contacts.findById(1))?.contact.email, "hr@acme.io");
  assert.equal(outboxRow(path, 1).to_address, "hr@acme.io");
  assert.match((await contacts.history(1)).at(-1)?.note ?? "", /address changed from jobs@acme\.io to hr@acme\.io$/);
});

test("approveDraft with another contact's address fails and changes nothing", async () => {
  const { contacts } = await setupDraft();
  await contacts.link(Contact.create({ email: "hr@other.io" }), 2, at);
  await contacts.createDraft(1, draft, meta, at);
  const before = (await contacts.history(1)).length;

  await assert.rejects(contacts.approveDraft(1, { ...draft, to: "hr@other.io" }, at2), {
    message: "Address hr@other.io already belongs to contact #2.",
  });

  assert.equal((await contacts.findDrafts()).length, 1);
  assert.equal((await contacts.findById(1))?.contact.status, "drafted");
  assert.equal((await contacts.history(1)).length, before);
});

test("dismissDraft cancels and sets the status", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await contacts.dismissDraft(1, "do_not_contact", at2);

  assert.deepEqual(await contacts.findDrafts(), []);
  assert.equal((await contacts.findById(1))?.contact.status, "do_not_contact");
  assert.equal(outboxRow(path, 1).status, "cancelled");
  assert.equal((await contacts.history(1)).at(-1)?.note, "dismissed draft #1");
});

test("approving a dismissed draft fails", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);
  await contacts.dismissDraft(1, "skipped", at2);

  await assert.rejects(contacts.approveDraft(1, draft, at2), { message: "Outbox row 1 is not a draft." });
});

test("a contact moved away from drafted by hand drops out of the drafts", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await contacts.changeStatus(1, "drafted", "skipped", null, at2);

  assert.deepEqual(await contacts.findDrafts(), []);
});

// Spec 010: sending.
const later = new Date("2026-11-20T00:00:00.000Z");

/** Contact 1 queued, outbox row 1 pending with not_before = at. */
async function queued() {
  const ctx = await setupDraft();
  await ctx.contacts.createDraft(1, draft, meta, at);
  await ctx.contacts.approveDraft(1, draft, at);
  return ctx;
}

test("claimNext takes the due row and stamps it", async () => {
  const { contacts, path } = await queued();

  assert.deepEqual(await contacts.claimNext(at2, "<m1@x.io>"), {
    id: 1, contactId: 1, to: "jobs@acme.io", subject: "Hello", body: "Hi Jane", messageId: "<m1@x.io>", attempts: 1,
  });
  assert.equal(outboxRow(path, 1).status, "sending");
});

test("claimNext keeps an existing Message-ID", async () => {
  const { contacts } = await queued();
  await contacts.claimNext(at2, "<m1@x.io>");
  await contacts.releaseClaim(1);

  const again = await contacts.claimNext(at2, "<m2@x.io>");
  assert.equal(again?.messageId, "<m1@x.io>");
  assert.equal(again?.attempts, 1);
});

test("claimNext skips rows not yet due and contacts not queued", async () => {
  const { contacts } = await queued();
  assert.equal(await contacts.claimNext(new Date(at.getTime() - 60_000), "<m1@x.io>"), null);

  await contacts.changeStatus(1, "queued", "do_not_contact", null, at2);
  assert.equal(await contacts.claimNext(at2, "<m1@x.io>"), null);
});

test("two repositories never claim the same row", async () => {
  const { contacts, path } = await queued();
  const other = new PrismaContactRepository(await openDatabase(path));

  assert.equal((await contacts.claimNext(at2, "<m1@x.io>"))?.id, 1);
  assert.equal(await other.claimNext(at2, "<m2@x.io>"), null);
});

test("markSent records the send", async () => {
  const { contacts, path } = await queued();
  await contacts.claimNext(at2, "<m1@x.io>");

  await contacts.markSent(1, at2);

  const row = outboxRow(path, 1);
  assert.equal(row.status, "sent");
  assert.equal(row.sent_at, at2.toISOString());
  assert.equal((await contacts.findById(1))?.contact.status, "emailed");
  assert.equal((await contacts.history(1)).at(-1)?.note, "sent #1");
  assert.equal(await contacts.sentSince(at), 1);
  assert.equal(await contacts.sentSince(later), 0);
});

test("the send transitions refuse a row that is not being sent", async () => {
  const { contacts, path } = await queued();
  const message = "Outbox row 1 is not being sent.";
  await assert.rejects(contacts.markSent(1, at2), { message });
  await assert.rejects(contacts.deferSend(1, later, "x"), { message });
  await assert.rejects(contacts.failSend(1, "x"), { message });
  await assert.rejects(contacts.releaseClaim(1), { message });
  await assert.rejects(contacts.resolveOutbox(1, "sent", at2), { message });
  assert.equal(outboxRow(path, 1).status, "pending");
  assert.equal((await contacts.findById(1))?.contact.status, "queued");
});

test("deferSend and failSend", async () => {
  const { contacts, path } = await queued();
  await contacts.claimNext(at2, "<m1@x.io>");

  await contacts.deferSend(1, later, "421 try later");
  const deferred = outboxRow(path, 1);
  assert.equal(deferred.status, "pending");
  assert.equal(deferred.not_before, later.toISOString());
  assert.equal(deferred.last_error, "421 try later");
  assert.equal(await contacts.countDue(at2), 0);
  assert.equal(await contacts.countDue(later), 1);

  await contacts.claimNext(later, "<m1@x.io>");
  await contacts.failSend(1, "550 no such user");
  assert.equal(outboxRow(path, 1).status, "failed");
  assert.equal(outboxRow(path, 1).last_error, "550 no such user");
});

test("findStuck and resolveOutbox", async () => {
  const { contacts, path } = await queued();
  await contacts.claimNext(at2, "<m1@x.io>");
  assert.deepEqual((await contacts.findStuck()).map((r) => r.id), [1]);

  await contacts.resolveOutbox(1, "sent", at2);
  assert.equal(outboxRow(path, 1).status, "sent");
  assert.equal((await contacts.findById(1))?.contact.status, "emailed");
  assert.deepEqual(await contacts.findStuck(), []);

  await contacts.link(Contact.create({ email: "hr@beta.io" }), 2, at);
  await contacts.createDraft(2, { ...draft, to: "hr@beta.io" }, meta, at);
  await contacts.approveDraft(2, { ...draft, to: "hr@beta.io" }, at);
  await contacts.claimNext(at2, "<m2@x.io>");
  await contacts.resolveOutbox(2, "retry", later);
  assert.equal(outboxRow(path, 2).status, "pending");
  assert.equal(outboxRow(path, 2).not_before, later.toISOString());
  await assert.rejects(contacts.resolveOutbox(2, "retry", later), { message: "Outbox row 2 is not stuck or failed." });

  await contacts.claimNext(later, "<m2@x.io>");
  await contacts.failSend(2, "550");
  await contacts.resolveOutbox(2, "retry", later);
  assert.equal(outboxRow(path, 2).status, "pending");
  assert.equal(outboxRow(path, 2).attempts, 0);
});

test("listOutbox filters by status, oldest first", async () => {
  const { contacts } = await queued();
  const [row] = await contacts.listOutbox(["pending"]);
  assert.equal(row?.id, 1);
  assert.equal(row?.to, "jobs@acme.io");
  assert.equal(row?.status, "pending");
  assert.deepEqual(row?.notBefore, at);
  assert.equal(row?.sentAt, null);
  assert.deepEqual(await contacts.listOutbox(["sent", "failed"]), []);
});

test("changeStatus from queued settles the pending row", async () => {
  {
    const { contacts, path } = await queued();
    await contacts.changeStatus(1, "queued", "drafted", null, at2);
    assert.equal(outboxRow(path, 1).status, "draft");
    assert.deepEqual((await contacts.findDrafts()).map((d) => d.id), [1]);
  }
  for (const to of ["do_not_contact", "emailed"] as const) {
    const { contacts, path } = await queued();
    await contacts.changeStatus(1, "queued", to, null, at2);
    assert.equal(outboxRow(path, 1).status, "cancelled");
  }
  {
    const { contacts } = await queued();
    await contacts.claimNext(at2, "<m1@x.io>");
    await assert.rejects(contacts.changeStatus(1, "queued", "emailed", null, at2), {
      message: "Contact 1 has an e-mail being sent; settle it with --outbox-resolve first.",
    });
    assert.equal((await contacts.findById(1))?.contact.status, "queued");
  }
});

test("a claim waits for another run's write lock instead of failing", async () => {
  const { contacts, path } = await queued();
  const { Worker } = await import("node:worker_threads");
  // Another connection holds the write lock for 300 ms, as a second --send run would mid-transaction.
  const worker = new Worker(
    `const { DatabaseSync } = require("node:sqlite");
     const { parentPort, workerData } = require("node:worker_threads");
     const db = new DatabaseSync(workerData);
     db.exec("PRAGMA busy_timeout = 5000");
     db.exec("BEGIN IMMEDIATE");
     db.prepare("UPDATE outbox SET last_error = NULL WHERE id = 999").run();
     parentPort.postMessage("locked");
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
     db.exec("COMMIT");
     db.close();`,
    { eval: true, workerData: path },
  );
  await new Promise((resolve) => worker.once("message", resolve));

  assert.equal((await contacts.claimNext(at2, "<m1@x.io>"))?.id, 1);
  await new Promise((resolve) => worker.once("exit", resolve));
});

// Spec 017: unsent drafts are rewritten or cancelled.
test("createDraft keeps the fingerprint when there is one", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, { ...meta, fingerprint: "f1" }, at);

  assert.equal((await contacts.findDrafts())[0]?.fingerprint, "f1");
});

test("a draft without a fingerprint has no fingerprint key", async () => {
  const { contacts } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  assert.ok(!("fingerprint" in (await contacts.findDrafts())[0]!));
});

test("rewriteDraft replaces the text of the same draft", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, { ...meta, fingerprint: "f1" }, at);
  const events = (await contacts.history(1)).length;

  await contacts.rewriteDraft(1, { subject: "New", body: "New body" }, { language: "es", warnings: ["w"], fingerprint: "f2" });

  const [rewritten, ...rest] = await contacts.findDrafts();
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [rewritten?.id, rewritten?.to, rewritten?.subject, rewritten?.body, rewritten?.language, rewritten?.warnings, rewritten?.fingerprint],
    [1, draft.to, "New", "New body", "es", ["w"], "f2"],
  );
  assert.equal(outboxRow(path, 1).status, "draft");
  assert.equal((await contacts.findById(1))?.contact.status, "drafted");
  assert.equal((await contacts.history(1)).length, events);
});

test("cancelDraft cancels the row and gives the contact back as new", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);

  await contacts.cancelDraft(1, "no qualifying post", at2);

  assert.equal(outboxRow(path, 1).status, "cancelled");
  assert.equal((await contacts.findById(1))?.contact.status, "new");
  assert.deepEqual((await contacts.history(1)).at(-1), {
    from: "drafted",
    to: "new",
    note: "cancelled draft #1: no qualifying post",
    at: at2,
  });
  assert.equal((await contacts.findOutreachHistory())[0]?.hasOutbox, false);

  assert.equal(await contacts.createDraft(1, draft, meta, at2), 2);
  assert.deepEqual((await contacts.findDrafts()).map((found) => found.id), [2]);
});

test("an approved e-mail can be neither rewritten nor cancelled", async () => {
  const { contacts, path } = await setupDraft();
  await contacts.createDraft(1, draft, meta, at);
  await contacts.approveDraft(1, draft, at);

  await assert.rejects(contacts.rewriteDraft(1, { subject: "New", body: "New" }, meta), { message: "Outbox row 1 is not a draft." });
  await assert.rejects(contacts.cancelDraft(1, "no qualifying post", at2), { message: "Outbox row 1 is not a draft." });

  assert.deepEqual([outboxRow(path, 1).status, outboxRow(path, 1).subject], ["pending", draft.subject]);
  assert.equal((await contacts.findById(1))?.contact.status, "queued");
});

test("claimNext and countDue can be limited to one contact", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);
  await contacts.link(Contact.create({ email: "hr@other.io" }), 2, at);
  for (const [id, to] of [[1, "jobs@acme.io"], [2, "hr@other.io"]] as const) {
    const draft = await contacts.createDraft(id, { to, subject: "S", body: "B" }, { language: "en", warnings: [] }, at);
    await contacts.approveDraft(draft, { to, subject: "S", body: "B" }, at);
  }

  assert.equal(await contacts.countDue(at, 2), 1);
  assert.equal((await contacts.claimNext(at, "<m@x>", 2))?.contactId, 2);
  assert.equal(await contacts.claimNext(at, "<n@x>", 2), null);
  assert.equal(await contacts.countDue(at), 1);
});
