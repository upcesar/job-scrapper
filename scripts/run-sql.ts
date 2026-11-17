// Dev tool: runs a .sql file against a SQLite database (read-only) and prints the rows.
// Usage: npm run sql -- <file.sql> [database path]   (default: data/posts.db)
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const [sqlPath, dbPath = "data/posts.db"] = process.argv.slice(2);
if (!sqlPath) {
  console.error("Usage: npm run sql -- <file.sql> [database path]");
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const rows = db.prepare(readFileSync(sqlPath, "utf8")).all();

console.table(rows);
console.log(`${rows.length} rows from ${dbPath}`);
