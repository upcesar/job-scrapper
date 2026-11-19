-- CreateTable
CREATE TABLE "posts" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "source" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "author_name" TEXT,
    "author_url" TEXT,
    "author_headline" TEXT,
    "post_url" TEXT,
    "body" TEXT NOT NULL,
    "posted_at" TEXT,
    "captured_at" TEXT NOT NULL,
    "reactions" INTEGER NOT NULL DEFAULT 0,
    "comments" INTEGER NOT NULL DEFAULT 0,
    "reposts" INTEGER NOT NULL DEFAULT 0,
    "is_job_offer" INTEGER NOT NULL DEFAULT 0,
    "job_signals" TEXT NOT NULL DEFAULT '',
    "lang" TEXT NOT NULL DEFAULT 'en'
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "status" TEXT NOT NULL,
    "created_at" TEXT NOT NULL,
    "updated_at" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "contact_posts" (
    "contact_id" INTEGER NOT NULL,
    "post_id" INTEGER NOT NULL,

    PRIMARY KEY ("contact_id", "post_id"),
    CONSTRAINT "contact_posts_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "contact_events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "contact_id" INTEGER NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT NOT NULL,
    "note" TEXT,
    "at" TEXT NOT NULL,
    CONSTRAINT "contact_events_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "contact_id" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "to_address" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "attachment_path" TEXT,
    "message_id" TEXT,
    "in_reply_to" TEXT,
    "not_before" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "sent_at" TEXT,
    "lang" TEXT NOT NULL,
    "warnings" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "outbox_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "posts_content_hash_key" ON "posts"("content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "posts_source_external_id_key" ON "posts"("source", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_email_key" ON "contacts"("email");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_message_id_key" ON "outbox"("message_id");

-- CreateIndex
CREATE INDEX "outbox_sent_at" ON "outbox"("sent_at");


-- Hand-written: Prisma can't model these.

-- Keyword search (spec 002): rowid matches posts.id.
CREATE VIRTUAL TABLE IF NOT EXISTS "posts_fts" USING fts5(body, author_name);

-- A deleted post must not leave links behind, or a later post could be attached to the wrong contact.
CREATE TRIGGER IF NOT EXISTS "unlink_deleted_post" AFTER DELETE ON "posts"
BEGIN
  DELETE FROM "contact_posts" WHERE "post_id" = OLD."id";
END;
