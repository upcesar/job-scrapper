import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient, type Prisma } from "../../generated/prisma/client.js";

export type { PrismaClient };

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../prisma/migrations");

/** Tables the app created itself before Prisma took over; their presence marks a database to baseline. */
const LEGACY_TABLES = ["posts", "contacts", "contact_posts", "contact_events", "outbox"];

/**
 * Opens (creating it if needed) the SQLite file at `path`, brings it up to date with prisma/migrations and returns a
 * client. Same bookkeeping table as `prisma migrate deploy`, so the CLI and the app agree on what has run.
 * Call `client.$disconnect()` when done.
 */
export async function openDatabase(path: string): Promise<PrismaClient> {
  mkdirSync(dirname(path), { recursive: true });
  applyMigrations(path);
  // Spec 010: the adapter's connection waits up to 5 s for a lock (better-sqlite3's default) instead of failing at once.
  return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: `file:${path}` }) });
}

function applyMigrations(path: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id" TEXT PRIMARY KEY NOT NULL,
      "checksum" TEXT NOT NULL,
      "finished_at" DATETIME,
      "migration_name" TEXT NOT NULL,
      "logs" TEXT,
      "rolled_back_at" DATETIME,
      "started_at" DATETIME NOT NULL DEFAULT current_timestamp,
      "applied_steps_count" INTEGER UNSIGNED NOT NULL DEFAULT 0
    )`);

    const names = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();

    for (const name of names) {
      const sql = readFileSync(join(MIGRATIONS_DIR, name, "migration.sql"), "utf8");
      // IMMEDIATE: two processes starting together queue up instead of both running the same migration.
      db.exec("BEGIN IMMEDIATE");
      try {
        const done = db.prepare("SELECT 1 FROM _prisma_migrations WHERE migration_name = ? AND finished_at IS NOT NULL").get(name);
        if (!done) {
          if (name !== names[0] || !isLegacyDatabase(db)) db.exec(sql);
          db.prepare(
            `INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, applied_steps_count)
             VALUES (?, ?, current_timestamp, ?, 1)`,
          ).run(randomUUID(), createHash("sha256").update(sql).digest("hex"), name);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  } finally {
    db.close();
  }
}

/**
 * A database written by the app before Prisma already has the init migration's tables, so that migration is only
 * recorded, not run. Throws if it is older than the columns added in specs 006 and 009.
 */
function isLegacyDatabase(db: DatabaseSync): boolean {
  const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name));
  const present = LEGACY_TABLES.filter((table) => tables.has(table));
  if (present.length === 0) return false;

  const columns = new Set((db.prepare("PRAGMA table_info(posts)").all() as { name: string }[]).map((c) => c.name));
  if (present.length < LEGACY_TABLES.length || !columns.has("is_job_offer") || !columns.has("lang")) {
    throw new Error(
      "This database is from an old version of the app. Open it once with the version before Prisma (git tag or commit e2f3ee3) so it is brought up to date, then try again.",
    );
  }
  return true;
}

/** What an interactive `$transaction` callback receives. */
export type Tx = Prisma.TransactionClient;

/**
 * Takes SQLite's write lock at the start of a transaction. Prisma opens transactions with a deferred BEGIN, which
 * fails at once with "database is locked" when a read lock can't be upgraded; after this no-op write the transaction
 * waits for a busy database instead (the equivalent of BEGIN IMMEDIATE).
 */
export async function lockForWrite(tx: Tx): Promise<void> {
  await tx.$executeRaw`UPDATE _prisma_migrations SET id = id WHERE 0`;
}
