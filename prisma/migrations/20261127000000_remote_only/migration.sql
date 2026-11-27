-- Spec 017: remote-only offers. The AI's verdict per post, what each draft was written from, and the blocking phrases.
ALTER TABLE "posts" ADD COLUMN "ai_remote" INTEGER;
ALTER TABLE "outbox" ADD COLUMN "fingerprint" TEXT;
CREATE TABLE "constraints" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
  "phrase" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "active" INTEGER NOT NULL DEFAULT 1,
  "post_id" INTEGER,
  "note" TEXT,
  "created_at" TEXT NOT NULL
);
CREATE UNIQUE INDEX "constraints_phrase" ON "constraints" ("phrase") WHERE "phrase" <> '';
INSERT INTO "constraints" ("phrase", "source", "created_at") VALUES
  ('not a remote position', 'seed', '2026-11-27T00:00:00.000Z'),
  ('not a fully remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('no remote option', 'seed', '2026-11-27T00:00:00.000Z'),
  ('occasional onsite', 'seed', '2026-11-27T00:00:00.000Z'),
  ('occasional on-site', 'seed', '2026-11-27T00:00:00.000Z'),
  ('occasional office', 'seed', '2026-11-27T00:00:00.000Z'),
  ('initially remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('90% remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('80% remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('70% remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('60% remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('50% remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('day remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('days remote', 'seed', '2026-11-27T00:00:00.000Z'),
  ('rest remote', 'seed', '2026-11-27T00:00:00.000Z');
