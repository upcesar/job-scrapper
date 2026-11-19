import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, type PrismaClient } from "./database.js";

/** A fresh, migrated database file in a temp folder. File-backed so tests can open the same file directly. */
export async function tempDatabase(): Promise<{ path: string; prisma: PrismaClient }> {
  const path = join(mkdtempSync(join(tmpdir(), "job-scrapper-")), "posts.db");
  return { path, prisma: await openDatabase(path) };
}
