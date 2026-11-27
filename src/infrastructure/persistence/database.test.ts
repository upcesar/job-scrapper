import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Post } from "../../domain/Post.js";
import { openDatabase } from "./database.js";
import { PrismaConstraintRepository } from "./PrismaConstraintRepository.js";
import { PrismaPostRepository } from "./PrismaPostRepository.js";

const newPath = () => join(mkdtempSync(join(tmpdir(), "job-scrapper-db-")), "nested", "posts.db");
const names = (path: string, type: string) =>
  (new DatabaseSync(path).prepare("SELECT name FROM sqlite_master WHERE type = ?").all(type) as { name: string }[]).map((r) => r.name);

test("a new database gets its folder, every table, the search index and the trigger", async () => {
  const path = newPath();
  await openDatabase(path);

  const tables = names(path, "table");
  for (const table of ["posts", "contacts", "contact_posts", "contact_events", "outbox", "constraints", "posts_fts", "_prisma_migrations"]) {
    assert.ok(tables.includes(table), table);
  }
  assert.ok(names(path, "trigger").includes("unlink_deleted_post"));
  assert.ok(names(path, "index").includes("outbox_sent_at"));
});

test("opening twice records each migration once", async () => {
  const path = newPath();
  await openDatabase(path);
  await openDatabase(path);

  const applied = new DatabaseSync(path).prepare("SELECT COUNT(*) AS n FROM _prisma_migrations").get() as { n: number };
  assert.equal(applied.n, readdirSync(new URL("../../../prisma/migrations", import.meta.url)).filter((n) => !n.includes(".")).length);
});

/** The database the app wrote before Prisma: the init migration's tables, but no _prisma_migrations. */
function legacyDatabase(): string {
  const path = newPath();
  const dir = new URL("../../../prisma/migrations/", import.meta.url);
  const init = readdirSync(dir).filter((n) => !n.includes(".")).sort()[0]!;
  mkdirSync(join(path, ".."), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL(`${init}/migration.sql`, dir), "utf8"));
  db.prepare("INSERT INTO posts (source, external_id, content_hash, body, captured_at, is_job_offer, lang) VALUES (?, ?, ?, ?, ?, 1, 'pt')")
    .run("linkedin", "urn:old", "hash", "Vaga remota", "2026-11-16T00:00:00Z");
  db.exec("INSERT INTO posts_fts (rowid, body, author_name) VALUES (1, 'Vaga remota', '')");
  db.close();
  return path;
}

test("a database from before Prisma is kept as it is and its rows still read", async () => {
  const path = legacyDatabase();
  const prisma = await openDatabase(path);

  const [post] = await new PrismaPostRepository(prisma).findAll();
  assert.equal(post?.externalId, "urn:old");
  assert.equal((await new PrismaPostRepository(prisma).findAllWithIds())[0]?.aiRemote, null);
  assert.equal((await new PrismaConstraintRepository(prisma).findActivePhrases()).length, 15);
  assert.equal((await new PrismaPostRepository(prisma).search("remota")).length, 1);
  const applied = new DatabaseSync(path).prepare("SELECT COUNT(*) AS n FROM _prisma_migrations").get() as { n: number };
  assert.ok(applied.n >= 1);
});

test("a database from before the lang column is refused with a clear message", async () => {
  const path = legacyDatabase();
  const db = new DatabaseSync(path);
  db.exec("ALTER TABLE posts DROP COLUMN lang");
  db.close();

  await assert.rejects(openDatabase(path), /old version of the app/);
});
