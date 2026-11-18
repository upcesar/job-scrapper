import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ContactEvent,
  ContactPostRef,
  ContactRepository,
  LinkResult,
  StoredContact,
} from "../../application/ContactRepository.js";
import { Contact, type ContactStatus } from "../../domain/Contact.js";

interface ContactRow {
  id: number;
  email: string;
  name: string | null;
  status: ContactStatus;
  updated_at: string;
}

/** SQLite implementation of ContactRepository. Shares the posts database file (spec 008). */
export class SqliteContactRepository implements ContactRepository {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS contact_posts (
        contact_id INTEGER NOT NULL REFERENCES contacts(id),
        post_id INTEGER NOT NULL,
        PRIMARY KEY (contact_id, post_id)
      );
      CREATE TABLE IF NOT EXISTS contact_events (
        id INTEGER PRIMARY KEY,
        contact_id INTEGER NOT NULL REFERENCES contacts(id),
        from_status TEXT,
        to_status TEXT NOT NULL,
        note TEXT,
        at TEXT NOT NULL
      );
      -- SQLite reuses the id of a deleted newest post, so a stale link would attach an unrelated post.
      CREATE TRIGGER IF NOT EXISTS unlink_deleted_post AFTER DELETE ON posts
      BEGIN
        DELETE FROM contact_posts WHERE post_id = OLD.id;
      END;
      DELETE FROM contact_posts WHERE post_id NOT IN (SELECT id FROM posts);
    `);
  }

  async link(contact: Contact, postId: number, at: Date): Promise<LinkResult> {
    return this.transaction(() => {
      const existing = this.db.prepare("SELECT id FROM contacts WHERE email = ?").get(contact.email) as
        | { id: number }
        | undefined;
      let contactId = existing?.id;

      if (contactId === undefined) {
        const stamp = at.toISOString();
        const inserted = this.db
          .prepare("INSERT INTO contacts (email, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
          .run(contact.email, contact.name, contact.status, stamp, stamp);
        contactId = Number(inserted.lastInsertRowid);
        this.addEvent(contactId, null, contact.status, `from post #${postId}`, at);
      }

      const linked = this.db
        .prepare("INSERT OR IGNORE INTO contact_posts (contact_id, post_id) VALUES (?, ?)")
        .run(contactId, postId);

      if (existing === undefined) return "created";
      return linked.changes > 0 ? "linked" : "known";
    });
  }

  async findAll(status?: ContactStatus): Promise<StoredContact[]> {
    const rows = (
      status
        ? this.db.prepare("SELECT * FROM contacts WHERE status = ? ORDER BY id").all(status)
        : this.db.prepare("SELECT * FROM contacts ORDER BY id").all()
    ) as unknown as ContactRow[];
    return rows.map((row) => this.toStored(row));
  }

  async findById(id: number): Promise<StoredContact | null> {
    const row = this.db.prepare("SELECT * FROM contacts WHERE id = ?").get(id) as ContactRow | undefined;
    return row ? this.toStored(row) : null;
  }

  async history(id: number): Promise<ContactEvent[]> {
    const rows = this.db
      .prepare("SELECT from_status, to_status, note, at FROM contact_events WHERE contact_id = ? ORDER BY id")
      .all(id) as unknown as { from_status: ContactStatus | null; to_status: ContactStatus; note: string | null; at: string }[];
    return rows.map((row) => ({ from: row.from_status, to: row.to_status, note: row.note, at: new Date(row.at) }));
  }

  async changeStatus(id: number, from: ContactStatus, to: ContactStatus, note: string | null, at: Date): Promise<void> {
    this.transaction(() => {
      const updated = this.db
        .prepare("UPDATE contacts SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
        .run(to, at.toISOString(), id, from);
      if (updated.changes === 0) throw new Error(`Contact ${id} is not ${from}.`);
      this.addEvent(id, from, to, note, at);
    });
  }

  private addEvent(contactId: number, from: ContactStatus | null, to: ContactStatus, note: string | null, at: Date): void {
    this.db
      .prepare("INSERT INTO contact_events (contact_id, from_status, to_status, note, at) VALUES (?, ?, ?, ?, ?)")
      .run(contactId, from, to, note, at.toISOString());
  }

  /** Runs `work` in one transaction, rolling back if it throws. */
  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Posts deleted later (e.g. by --remove-duplicates) drop out of the join. */
  private toStored(row: ContactRow): StoredContact {
    const posts = this.db
      .prepare(
        `SELECT p.id, p.post_url AS url FROM contact_posts cp
           JOIN posts p ON p.id = cp.post_id
          WHERE cp.contact_id = ?
          ORDER BY p.id`,
      )
      .all(row.id) as unknown as ContactPostRef[];
    return {
      id: row.id,
      contact: Contact.create({ email: row.email, name: row.name, status: row.status }),
      posts: posts.map((p) => ({ id: p.id, url: p.url })),
      updatedAt: new Date(row.updated_at),
    };
  }
}
