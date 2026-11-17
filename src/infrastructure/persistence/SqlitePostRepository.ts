import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { PostRepository, SaveResult } from "../../application/PostRepository.js";
import { Post } from "../../domain/Post.js";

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
        UNIQUE (source, external_id),
        UNIQUE (content_hash)
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(body, author_name);
    `);
  }

  async save(post: Post): Promise<SaveResult> {
    this.db.exec("BEGIN");
    try {
      const result = this.db
        .prepare(
          `INSERT OR IGNORE INTO posts
            (source, external_id, content_hash, author_name, author_url, author_headline, post_url,
             body, posted_at, captured_at, reactions, comments, reposts)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        );

      if (result.changes === 0) {
        this.db.exec("ROLLBACK");
        return "duplicate";
      }

      this.db
        .prepare("INSERT INTO posts_fts (rowid, body, author_name) VALUES (?, ?, ?)")
        .run(result.lastInsertRowid, post.body, post.authorName ?? "");
      this.db.exec("COMMIT");
      return "saved";
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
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
