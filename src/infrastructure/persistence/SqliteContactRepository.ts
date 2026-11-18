import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  ClaimedMail,
  ContactEvent,
  ContactPostRef,
  ContactRepository,
  DismissStatus,
  Draft,
  DraftContent,
  DraftMeta,
  LinkResult,
  OutboxRow,
  OutboxStatus,
  StoredContact,
} from "../../application/ContactRepository.js";
import { Contact, type ContactStatus } from "../../domain/Contact.js";
import type { Language } from "../../domain/detectLanguage.js";

interface DraftRow {
  id: number;
  contact_id: number;
  to_address: string;
  subject: string;
  body_text: string;
  lang: Language;
  warnings: string;
  name: string | null;
}

interface OutboxRecord {
  id: number;
  contact_id: number;
  kind: string;
  to_address: string;
  subject: string;
  body_text: string;
  message_id: string | null;
  status: OutboxStatus;
  attempts: number;
  not_before: string;
  last_error: string | null;
  sent_at: string | null;
}

/** Oldest due pending row of a queued contact: what claimNext picks and countDue counts. */
const DUE = `FROM outbox o JOIN contacts c ON c.id = o.contact_id
              WHERE o.status = 'pending' AND o.not_before <= ? AND c.status = 'queued'`;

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
    // Spec 010: a second run (or --outbox while --send runs) waits for the lock instead of failing at once.
    this.db.exec("PRAGMA busy_timeout = 5000");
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
      -- Spec 009: e-mails waiting for review (draft) or for sending (pending). message_id is set in phase 010.
      CREATE TABLE IF NOT EXISTS outbox (
        id INTEGER PRIMARY KEY,
        contact_id INTEGER NOT NULL REFERENCES contacts(id),
        kind TEXT NOT NULL,
        to_address TEXT NOT NULL,
        subject TEXT NOT NULL,
        body_text TEXT NOT NULL,
        attachment_path TEXT,
        message_id TEXT UNIQUE,
        in_reply_to TEXT,
        not_before TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        sent_at TEXT,
        lang TEXT NOT NULL,
        warnings TEXT NOT NULL DEFAULT ''
      );
      -- Spec 010: the rolling send caps count rows by sent_at.
      CREATE INDEX IF NOT EXISTS outbox_sent_at ON outbox(sent_at);
    `);
  }

  async createDraft(contactId: number, content: DraftContent, meta: DraftMeta, at: Date): Promise<number> {
    return this.transaction(() => {
      this.moveContact(contactId, "new", "drafted", at);
      const inserted = this.db
        .prepare(
          `INSERT INTO outbox (contact_id, kind, to_address, subject, body_text, not_before, status, lang, warnings)
           VALUES (?, 'initial', ?, ?, ?, ?, 'draft', ?, ?)`,
        )
        .run(contactId, content.to, content.subject, content.body, at.toISOString(), meta.language, meta.warnings.join("\n"));
      const id = Number(inserted.lastInsertRowid);
      this.addEvent(contactId, "new", "drafted", `draft #${id}`, at);
      return id;
    });
  }

  async findDrafts(): Promise<Draft[]> {
    const rows = this.db
      .prepare(
        `SELECT o.id, o.contact_id, o.to_address, o.subject, o.body_text, o.lang, o.warnings, c.name
           FROM outbox o JOIN contacts c ON c.id = o.contact_id
          WHERE o.status = 'draft' AND c.status = 'drafted'
          ORDER BY o.id`,
      )
      .all() as unknown as DraftRow[];
    return rows.map((row) => ({
      id: row.id,
      contactId: row.contact_id,
      contactName: row.name,
      posts: this.postsOf(row.contact_id),
      to: row.to_address,
      subject: row.subject,
      body: row.body_text,
      language: row.lang,
      warnings: row.warnings === "" ? [] : row.warnings.split("\n"),
    }));
  }

  async approveDraft(id: number, content: DraftContent, at: Date): Promise<void> {
    this.transaction(() => {
      const contactId = this.draftContact(id);
      const { email } = this.db.prepare("SELECT email FROM contacts WHERE id = ?").get(contactId) as { email: string };
      let note = `approved draft #${id}`;

      if (content.to !== email) {
        const owner = this.db.prepare("SELECT id FROM contacts WHERE email = ?").get(content.to) as { id: number } | undefined;
        if (owner) throw new Error(`Address ${content.to} already belongs to contact #${owner.id}.`);
        this.db.prepare("UPDATE contacts SET email = ? WHERE id = ?").run(content.to, contactId);
        note += `, address changed from ${email} to ${content.to}`;
      }

      this.db
        .prepare("UPDATE outbox SET status = 'pending', to_address = ?, subject = ?, body_text = ?, not_before = ? WHERE id = ?")
        .run(content.to, content.subject, content.body, at.toISOString(), id);
      this.moveContact(contactId, "drafted", "queued", at);
      this.addEvent(contactId, "drafted", "queued", note, at);
    });
  }

  async dismissDraft(id: number, status: DismissStatus, at: Date): Promise<void> {
    this.transaction(() => {
      const contactId = this.draftContact(id);
      this.db.prepare("UPDATE outbox SET status = 'cancelled' WHERE id = ?").run(id);
      this.moveContact(contactId, "drafted", status, at);
      this.addEvent(contactId, "drafted", status, `dismissed draft #${id}`, at);
    });
  }

  /** The contact of a row still in `draft`; throws otherwise. */
  private draftContact(id: number): number {
    const row = this.db.prepare("SELECT contact_id FROM outbox WHERE id = ? AND status = 'draft'").get(id) as
      | { contact_id: number }
      | undefined;
    if (!row) throw new Error(`Outbox row ${id} is not a draft.`);
    return row.contact_id;
  }

  /** Changes the status only if it is still `from`; throws `Contact <id> is not <from>.` otherwise. */
  private moveContact(id: number, from: ContactStatus, to: ContactStatus, at: Date): void {
    const updated = this.db
      .prepare("UPDATE contacts SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
      .run(to, at.toISOString(), id, from);
    if (updated.changes === 0) throw new Error(`Contact ${id} is not ${from}.`);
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
      if (from === "queued") {
        // Spec 010: a queued contact owns a pending e-mail; moving it settles that row in the same transaction.
        const sending = this.db.prepare("SELECT 1 FROM outbox WHERE contact_id = ? AND status = 'sending'").get(id);
        if (sending) throw new Error(`Contact ${id} has an e-mail being sent; settle it with --outbox-resolve first.`);
      }
      this.moveContact(id, from, to, at);
      if (from === "queued") {
        this.db
          .prepare("UPDATE outbox SET status = ? WHERE contact_id = ? AND status = 'pending'")
          .run(to === "drafted" ? "draft" : "cancelled", id);
      }
      this.addEvent(id, from, to, note, at);
    });
  }

  async findStuck(): Promise<OutboxRow[]> {
    return this.listOutbox(["sending"]);
  }

  async sentSince(at: Date): Promise<number> {
    const row = this.db
      .prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'sent' AND sent_at >= ?")
      .get(at.toISOString()) as { n: number };
    return row.n;
  }

  async countDue(now: Date): Promise<number> {
    return (this.db.prepare(`SELECT COUNT(*) AS n ${DUE}`).get(now.toISOString()) as { n: number }).n;
  }

  async claimNext(now: Date, messageId: string): Promise<ClaimedMail | null> {
    return this.transaction(() => {
      const due = this.db.prepare(`SELECT o.id ${DUE} ORDER BY o.id LIMIT 1`).get(now.toISOString()) as
        | { id: number }
        | undefined;
      if (!due) return null;
      // Guarded, so a second process that read the same id claims nothing.
      const claimed = this.db
        .prepare(
          `UPDATE outbox SET status = 'sending', attempts = attempts + 1, message_id = COALESCE(message_id, ?)
            WHERE id = ? AND status = 'pending'`,
        )
        .run(messageId, due.id);
      if (claimed.changes === 0) return null;
      const row = this.outboxRecord(due.id);
      return {
        id: row.id,
        contactId: row.contact_id,
        to: row.to_address,
        subject: row.subject,
        body: row.body_text,
        messageId: row.message_id!,
        attempts: row.attempts,
      };
    });
  }

  async markSent(id: number, at: Date): Promise<void> {
    this.transaction(() => this.recordSent(id, at));
  }

  async deferSend(id: number, notBefore: Date, error: string): Promise<void> {
    this.transaction(() =>
      this.fromSending(id, "UPDATE outbox SET status = 'pending', not_before = ?, last_error = ?", notBefore.toISOString(), error),
    );
  }

  async failSend(id: number, error: string): Promise<void> {
    this.transaction(() => this.fromSending(id, "UPDATE outbox SET status = 'failed', last_error = ?", error));
  }

  async releaseClaim(id: number): Promise<void> {
    this.transaction(() => this.fromSending(id, "UPDATE outbox SET status = 'pending', attempts = attempts - 1"));
  }

  async listOutbox(statuses: readonly OutboxStatus[]): Promise<OutboxRow[]> {
    if (statuses.length === 0) return [];
    const rows = this.db
      .prepare(`SELECT * FROM outbox WHERE status IN (${statuses.map(() => "?").join(", ")}) ORDER BY id`)
      .all(...statuses) as unknown as OutboxRecord[];
    return rows.map((row) => ({
      id: row.id,
      contactId: row.contact_id,
      kind: row.kind,
      to: row.to_address,
      subject: row.subject,
      body: row.body_text,
      messageId: row.message_id,
      status: row.status,
      attempts: row.attempts,
      notBefore: new Date(row.not_before),
      lastError: row.last_error,
      sentAt: row.sent_at === null ? null : new Date(row.sent_at),
    }));
  }

  async resolveOutbox(id: number, outcome: "sent" | "retry", at: Date): Promise<void> {
    this.transaction(() => {
      if (outcome === "sent") return this.recordSent(id, at);
      const updated = this.db
        .prepare(
          `UPDATE outbox SET status = 'pending', not_before = ?,
                  attempts = CASE WHEN status = 'failed' THEN 0 ELSE attempts END
            WHERE id = ? AND status IN ('sending', 'failed')`,
        )
        .run(at.toISOString(), id);
      if (updated.changes === 0) throw new Error(`Outbox row ${id} is not stuck or failed.`);
    });
  }

  /** sending → sent, the contact queued → emailed, and the event. Call inside a transaction. */
  private recordSent(id: number, at: Date): void {
    this.fromSending(id, "UPDATE outbox SET status = 'sent', sent_at = ?", at.toISOString());
    const { contact_id } = this.outboxRecord(id);
    this.moveContact(contact_id, "queued", "emailed", at);
    this.addEvent(contact_id, "queued", "emailed", `sent #${id}`, at);
  }

  /** Runs `update` (an UPDATE without WHERE) on a row only if it is `sending`; throws otherwise. */
  private fromSending(id: number, update: string, ...values: (string | number)[]): void {
    const updated = this.db.prepare(`${update} WHERE id = ? AND status = 'sending'`).run(...values, id);
    if (updated.changes === 0) throw new Error(`Outbox row ${id} is not being sent.`);
  }

  private outboxRecord(id: number): OutboxRecord {
    return this.db.prepare("SELECT * FROM outbox WHERE id = ?").get(id) as unknown as OutboxRecord;
  }

  private addEvent(contactId: number, from: ContactStatus | null, to: ContactStatus, note: string | null, at: Date): void {
    this.db
      .prepare("INSERT INTO contact_events (contact_id, from_status, to_status, note, at) VALUES (?, ?, ?, ?, ?)")
      .run(contactId, from, to, note, at.toISOString());
  }

  /**
   * Runs `work` in one transaction, rolling back if it throws. IMMEDIATE takes the write lock up front, so a busy
   * database is waited for (busy_timeout); a deferred BEGIN fails at once when its read lock cannot be upgraded.
   */
  private transaction<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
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
    return {
      id: row.id,
      contact: Contact.create({ email: row.email, name: row.name, status: row.status }),
      posts: this.postsOf(row.id),
      updatedAt: new Date(row.updated_at),
    };
  }

  private postsOf(contactId: number): ContactPostRef[] {
    const posts = this.db
      .prepare(
        `SELECT p.id, p.post_url AS url FROM contact_posts cp
           JOIN posts p ON p.id = cp.post_id
          WHERE cp.contact_id = ?
          ORDER BY p.id`,
      )
      .all(contactId) as unknown as ContactPostRef[];
    return posts.map((p) => ({ id: p.id, url: p.url }));
  }
}
