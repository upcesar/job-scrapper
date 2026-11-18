import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { PostRepository, ReclassifySummary, SaveResult, StoredPost } from "../../application/PostRepository.js";
import { classifyPost } from "../../domain/classifyPost.js";
import { detectLanguage } from "../../domain/detectLanguage.js";
import { Post } from "../../domain/Post.js";
import { isNearDuplicate } from "../../domain/nearDuplicate.js";

interface PostRow {
  source: string;
  external_id: string;
  body: string;
  author_name: string | null;
  author_url: string | null;
  author_headline: string | null;
  post_url: string | null;
  posted_at: string | null;
  reactions: number;
  comments: number;
  reposts: number;
}

export class SqlitePostRepository implements PostRepository {
  private readonly db: DatabaseSync;

  /** Pass ":memory:" for an in-memory database (used by tests). */
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    // Spec 010: a second run (or --outbox while --send runs) waits for the lock instead of failing at once.
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY,
        source TEXT NOT NULL,
        external_id TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        author_name TEXT,
        author_url TEXT,
        author_headline TEXT,
        post_url TEXT,
        body TEXT NOT NULL,
        posted_at TEXT,
        captured_at TEXT NOT NULL,
        reactions INTEGER NOT NULL DEFAULT 0,
        comments INTEGER NOT NULL DEFAULT 0,
        reposts INTEGER NOT NULL DEFAULT 0,
        is_job_offer INTEGER NOT NULL DEFAULT 0,
        job_signals TEXT NOT NULL DEFAULT '',
        lang TEXT NOT NULL DEFAULT 'en',
        UNIQUE (source, external_id),
        UNIQUE (content_hash)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(body, author_name);
    `);
    this.migrate();
  }

  async save(post: Post): Promise<SaveResult> {
    this.db.exec("BEGIN");
    try {
      const bodies = this.db.prepare("SELECT body FROM posts").all() as unknown as { body: string }[];
      const saved = !bodies.some((row) => isNearDuplicate(row.body, post.body)) && this.insert(post);
      this.db.exec(saved ? "COMMIT" : "ROLLBACK");
      return saved ? "saved" : "duplicate";
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async reclassify(): Promise<ReclassifySummary> {
    return this.classifyAll();
  }

  /** Keeps the earliest post of each group of near-duplicates and deletes the rest. */
  async removeNearDuplicates(): Promise<Post[]> {
    const rows = this.db.prepare("SELECT * FROM posts ORDER BY id").all() as unknown as (PostRow & { id: number })[];
    const kept: string[] = [];
    const removed: Post[] = [];

    this.db.exec("BEGIN");
    try {
      for (const row of rows) {
        if (kept.some((body) => isNearDuplicate(body, row.body))) {
          this.delete(row.id);
          removed.push(toPost(row));
        } else {
          kept.push(row.body);
        }
      }
      this.db.exec("COMMIT");
      return removed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Uses the current rule, not the stored flag, so no reclassify is needed after a rule change. */
  async removeNonJobOffers(): Promise<Post[]> {
    const rows = this.db.prepare("SELECT * FROM posts ORDER BY id").all() as unknown as (PostRow & { id: number })[];
    const removed: Post[] = [];

    this.db.exec("BEGIN");
    try {
      for (const row of rows) {
        const post = toPost(row);
        if (post.jobOffer.isJobOffer) continue;
        this.delete(row.id);
        removed.push(post);
      }
      this.db.exec("COMMIT");
      return removed;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Removes a post and its keyword-search entry. */
  private delete(id: number): void {
    this.db.prepare("DELETE FROM posts WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM posts_fts WHERE rowid = ?").run(id);
  }

  /** Older databases get the columns added since, each filled once for the stored posts. */
  private migrate(): void {
    const columns = this.db.prepare("PRAGMA table_info(posts)").all() as unknown as { name: string }[];
    const has = (name: string) => columns.some((column) => column.name === name);

    if (!has("is_job_offer")) {
      this.db.exec(`
        ALTER TABLE posts ADD COLUMN is_job_offer INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE posts ADD COLUMN job_signals TEXT NOT NULL DEFAULT '';
      `);
      this.classifyAll();
    }
    if (!has("lang")) {
      this.db.exec("ALTER TABLE posts ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'");
      this.detectAllLanguages();
    }
  }

  /** Spec 009: databases from before the lang column get each post's language once. */
  private detectAllLanguages(): void {
    const rows = this.db.prepare("SELECT id, body FROM posts").all() as unknown as { id: number; body: string }[];
    const update = this.db.prepare("UPDATE posts SET lang = ? WHERE id = ?");
    this.db.exec("BEGIN");
    try {
      for (const row of rows) update.run(detectLanguage(row.body), row.id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private classifyAll(): ReclassifySummary {
    const rows = this.db.prepare("SELECT id, body FROM posts").all() as unknown as { id: number; body: string }[];
    const update = this.db.prepare("UPDATE posts SET is_job_offer = ?, job_signals = ? WHERE id = ?");
    let jobOffers = 0;

    this.db.exec("BEGIN");
    try {
      for (const row of rows) {
        const { isJobOffer, signals } = classifyPost(row.body);
        if (isJobOffer) jobOffers++;
        update.run(isJobOffer ? 1 : 0, signals.join(","), row.id);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return { total: rows.length, jobOffers };
  }

  /** Inserts unless the id or opening text is already stored (spec 002). Returns whether a row was added. */
  private insert(post: Post): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO posts
          (source, external_id, content_hash, author_name, author_url, author_headline, post_url,
           body, posted_at, captured_at, reactions, comments, reposts, is_job_offer, job_signals, lang)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        post.source,
        post.externalId,
        post.contentHash,
        post.authorName,
        post.authorUrl,
        post.authorHeadline,
        post.postUrl,
        post.body,
        post.postedAt?.toISOString() ?? null,
        new Date().toISOString(),
        post.reactions,
        post.comments,
        post.reposts,
        post.jobOffer.isJobOffer ? 1 : 0,
        post.jobOffer.signals.join(","),
        post.language,
      );

    if (result.changes === 0) return false;

    this.db
      .prepare("INSERT INTO posts_fts (rowid, body, author_name) VALUES (?, ?, ?)")
      .run(result.lastInsertRowid, post.body, post.authorName ?? "");
    return true;
  }

  async search(keywords: string): Promise<Post[]> {
    const phrase = `"${keywords.replaceAll('"', '""')}"`;
    const rows = this.db
      .prepare(
        `SELECT p.* FROM posts_fts
           JOIN posts p ON p.id = posts_fts.rowid
          WHERE posts_fts MATCH ?
          ORDER BY p.id DESC`,
      )
      .all(phrase) as unknown as PostRow[];

    return rows.map(toPost);
  }

  async findAllWithIds(): Promise<StoredPost[]> {
    const rows = this.db.prepare("SELECT * FROM posts ORDER BY id").all() as unknown as (PostRow & { id: number })[];
    return rows.map((row) => ({ id: row.id, post: toPost(row) }));
  }

  async findAll(): Promise<Post[]> {
    const rows = this.db.prepare("SELECT * FROM posts ORDER BY id DESC").all() as unknown as PostRow[];
    return rows.map(toPost);
  }
}

function toPost(row: PostRow): Post {
  return Post.create({
    source: row.source,
    externalId: row.external_id,
    body: row.body,
    authorName: row.author_name,
    authorUrl: row.author_url,
    authorHeadline: row.author_headline,
    postUrl: row.post_url,
    postedAt: row.posted_at ? new Date(row.posted_at) : null,
    reactions: row.reactions,
    comments: row.comments,
    reposts: row.reposts,
  });
}
