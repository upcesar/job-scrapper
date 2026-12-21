import type {
  ClaimedMail,
  ContactEvent,
  ContactPostRef,
  ContactRepository,
  DismissStatus,
  Draft,
  DraftContent,
  DraftMeta,
  DraftPost,
  LinkResult,
  OutboxRow,
  OutboxStatus,
  StoredContact,
} from "../../application/ContactRepository.js";
import type { OutreachFact } from "../../domain/repeatOutreach.js";
import { Contact, type ContactStatus } from "../../domain/Contact.js";
import type { Language } from "../../domain/detectLanguage.js";
import type { Contact as ContactRecord, Outbox as OutboxRecord } from "../../generated/prisma/client.js";
import { lockForWrite, type PrismaClient, type Tx } from "./database.js";

/** Prisma implementation of ContactRepository on SQLite. Shares the posts database file (spec 008). */
export class PrismaContactRepository implements ContactRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createDraft(contactId: number, content: DraftContent, meta: DraftMeta, at: Date): Promise<number> {
    return this.transaction(async (tx) => {
      await moveContact(tx, contactId, "new", "drafted", at);
      const { id } = await tx.outbox.create({
        data: {
          contactId,
          kind: "initial",
          toAddress: content.to,
          subject: content.subject,
          bodyText: content.body,
          notBefore: at.toISOString(),
          status: "draft",
          lang: meta.language,
          warnings: meta.warnings.join("\n"),
          fingerprint: meta.fingerprint ?? null,
        },
      });
      await addEvent(tx, contactId, "new", "drafted", `draft #${id}`, at);
      return id;
    });
  }

  async findDrafts(): Promise<Draft[]> {
    const rows = await this.prisma.outbox.findMany({
      where: { status: "draft", contact: { status: "drafted" } },
      include: { contact: { select: { name: true } } },
      orderBy: { id: "asc" },
    });
    return Promise.all(
      rows.map(async (row) => ({
        id: row.id,
        contactId: row.contactId,
        contactName: row.contact.name,
        posts: await draftPostsOf(this.prisma, row.contactId),
        to: row.toAddress,
        subject: row.subject,
        body: row.bodyText,
        language: row.lang as Language,
        warnings: row.warnings === "" ? [] : row.warnings.split("\n"),
        ...(row.fingerprint === null ? {} : { fingerprint: row.fingerprint }),
      })),
    );
  }

  async rewriteDraft(id: number, content: Pick<DraftContent, "subject" | "body">, meta: DraftMeta): Promise<void> {
    await this.transaction(async (tx) => {
      await draftContact(tx, id);
      await tx.outbox.update({
        where: { id },
        data: {
          subject: content.subject,
          bodyText: content.body,
          lang: meta.language,
          warnings: meta.warnings.join("\n"),
          fingerprint: meta.fingerprint ?? null,
        },
      });
    });
  }

  async cancelDraft(id: number, reason: string, at: Date): Promise<void> {
    await this.transaction(async (tx) => {
      const contactId = await draftContact(tx, id);
      await tx.outbox.update({ where: { id }, data: { status: "cancelled" } });
      // A system move: --mark still refuses drafted → new, because it would leave the draft row behind.
      await moveContact(tx, contactId, "drafted", "new", at);
      await addEvent(tx, contactId, "drafted", "new", `cancelled draft #${id}: ${reason}`, at);
    });
  }

  async approveDraft(id: number, content: DraftContent, at: Date): Promise<void> {
    await this.transaction(async (tx) => {
      const contactId = await draftContact(tx, id);
      const { email } = await tx.contact.findUniqueOrThrow({ where: { id: contactId }, select: { email: true } });
      let note = `approved draft #${id}`;

      if (content.to !== email) {
        const owner = await tx.contact.findUnique({ where: { email: content.to }, select: { id: true } });
        if (owner) throw new Error(`Address ${content.to} already belongs to contact #${owner.id}.`);
        await tx.contact.update({ where: { id: contactId }, data: { email: content.to } });
        note += `, address changed from ${email} to ${content.to}`;
      }

      await tx.outbox.update({
        where: { id },
        data: { status: "pending", toAddress: content.to, subject: content.subject, bodyText: content.body, notBefore: at.toISOString() },
      });
      await moveContact(tx, contactId, "drafted", "queued", at);
      await addEvent(tx, contactId, "drafted", "queued", note, at);
    });
  }

  async dismissDraft(id: number, status: DismissStatus, at: Date): Promise<void> {
    await this.transaction(async (tx) => {
      const contactId = await draftContact(tx, id);
      await tx.outbox.update({ where: { id }, data: { status: "cancelled" } });
      await moveContact(tx, contactId, "drafted", status, at);
      await addEvent(tx, contactId, "drafted", status, `dismissed draft #${id}`, at);
    });
  }

  async link(contact: Contact, postId: number, at: Date): Promise<LinkResult> {
    return this.transaction(async (tx) => {
      const existing = await tx.contact.findUnique({ where: { email: contact.email }, select: { id: true } });
      let contactId = existing?.id;

      if (contactId === undefined) {
        const stamp = at.toISOString();
        const created = await tx.contact.create({
          data: { email: contact.email, name: contact.name, status: contact.status, createdAt: stamp, updatedAt: stamp },
        });
        contactId = created.id;
        await addEvent(tx, contactId, null, contact.status, `from post #${postId}`, at);
      }

      const alreadyLinked = await tx.contactPost.findUnique({ where: { contactId_postId: { contactId, postId } } });
      if (!alreadyLinked) await tx.contactPost.create({ data: { contactId, postId } });

      if (existing === null) return "created";
      return alreadyLinked ? "known" : "linked";
    });
  }

  async findAll(status?: ContactStatus): Promise<StoredContact[]> {
    const rows = await this.prisma.contact.findMany({ where: status ? { status } : {}, orderBy: { id: "asc" } });
    return Promise.all(rows.map((row) => this.toStored(row)));
  }

  async findById(id: number): Promise<StoredContact | null> {
    const row = await this.prisma.contact.findUnique({ where: { id } });
    return row ? this.toStored(row) : null;
  }

  async findByEmail(email: string): Promise<StoredContact | null> {
    const row = await this.prisma.contact.findUnique({ where: { email } });
    return row ? this.toStored(row) : null;
  }

  async findOutreachHistory(): Promise<OutreachFact[]> {
    const [contacts, outbox, events] = await Promise.all([
      this.prisma.contact.findMany({ select: { id: true, email: true, status: true }, orderBy: { id: "asc" } }),
      this.prisma.outbox.findMany({ select: { contactId: true, status: true, sentAt: true } }),
      this.prisma.contactEvent.findMany({ where: { toStatus: "emailed" }, select: { contactId: true, at: true } }),
    ]);

    const emailedAt = new Map<number, number>();
    const note = (contactId: number, iso: string | null) => {
      const time = iso ? Date.parse(iso) : Number.NaN;
      if (!Number.isNaN(time) && time > (emailedAt.get(contactId) ?? Number.NEGATIVE_INFINITY)) emailedAt.set(contactId, time);
    };
    const live = new Set<number>();
    for (const row of outbox) {
      if (row.status !== "cancelled") live.add(row.contactId);
      if (row.status === "sent") note(row.contactId, row.sentAt);
    }
    // A contact marked emailed by hand has no outbox row; the time of that change counts.
    for (const event of events) note(event.contactId, event.at);

    return contacts.map((row) => ({
      id: row.id,
      email: row.email,
      status: row.status as ContactStatus,
      emailedAt: emailedAt.has(row.id) ? new Date(emailedAt.get(row.id)!) : null,
      hasOutbox: live.has(row.id),
    }));
  }

  async findByPostId(postId: number): Promise<StoredContact[]> {
    const links = await this.prisma.contactPost.findMany({ where: { postId }, select: { contactId: true } });
    const rows = await this.prisma.contact.findMany({
      where: { id: { in: links.map((link) => link.contactId) } },
      orderBy: { id: "asc" },
    });
    return Promise.all(rows.map((row) => this.toStored(row)));
  }

  async history(id: number): Promise<ContactEvent[]> {
    const rows = await this.prisma.contactEvent.findMany({ where: { contactId: id }, orderBy: { id: "asc" } });
    return rows.map((row) => ({
      from: row.fromStatus as ContactStatus | null,
      to: row.toStatus as ContactStatus,
      note: row.note,
      at: new Date(row.at),
    }));
  }

  async changeStatus(id: number, from: ContactStatus, to: ContactStatus, note: string | null, at: Date): Promise<void> {
    await this.transaction(async (tx) => {
      if (from === "queued") {
        // Spec 010: a queued contact owns a pending e-mail; moving it settles that row in the same transaction.
        const sending = await tx.outbox.findFirst({ where: { contactId: id, status: "sending" }, select: { id: true } });
        if (sending) throw new Error(`Contact ${id} has an e-mail being sent; settle it with --outbox-resolve first.`);
      }
      await moveContact(tx, id, from, to, at);
      if (from === "queued") {
        await tx.outbox.updateMany({
          where: { contactId: id, status: "pending" },
          data: { status: to === "drafted" ? "draft" : "cancelled" },
        });
      }
      await addEvent(tx, id, from, to, note, at);
    });
  }

  async findStuck(): Promise<OutboxRow[]> {
    return this.listOutbox(["sending"]);
  }

  async sentSince(at: Date): Promise<number> {
    return this.prisma.outbox.count({ where: { status: "sent", sentAt: { gte: at.toISOString() } } });
  }

  async countDue(now: Date, contactId?: number): Promise<number> {
    return this.prisma.outbox.count({ where: due(now, contactId) });
  }

  async claimNext(now: Date, messageId: string, contactId?: number): Promise<ClaimedMail | null> {
    return this.transaction(async (tx) => {
      const next = await tx.outbox.findFirst({ where: due(now, contactId), orderBy: { id: "asc" } });
      if (!next) return null;
      // Guarded, so a second process that read the same id claims nothing.
      const claimed = await tx.outbox.updateMany({
        where: { id: next.id, status: "pending" },
        data: { status: "sending", attempts: { increment: 1 }, messageId: next.messageId ?? messageId },
      });
      if (claimed.count === 0) return null;
      const row = await tx.outbox.findUniqueOrThrow({ where: { id: next.id } });
      return {
        id: row.id,
        contactId: row.contactId,
        to: row.toAddress,
        subject: row.subject,
        body: row.bodyText,
        messageId: row.messageId!,
        attempts: row.attempts,
      };
    });
  }

  async markSent(id: number, at: Date): Promise<void> {
    await this.transaction((tx) => recordSent(tx, id, at));
  }

  async deferSend(id: number, notBefore: Date, error: string): Promise<void> {
    await this.transaction((tx) => fromSending(tx, id, { status: "pending", notBefore: notBefore.toISOString(), lastError: error }));
  }

  async failSend(id: number, error: string): Promise<void> {
    await this.transaction((tx) => fromSending(tx, id, { status: "failed", lastError: error }));
  }

  async releaseClaim(id: number): Promise<void> {
    await this.transaction((tx) => fromSending(tx, id, { status: "pending", attempts: { decrement: 1 } }));
  }

  async listOutbox(statuses: readonly OutboxStatus[]): Promise<OutboxRow[]> {
    if (statuses.length === 0) return [];
    const rows = await this.prisma.outbox.findMany({ where: { status: { in: [...statuses] } }, orderBy: { id: "asc" } });
    return rows.map(toOutboxRow);
  }

  async resolveOutbox(id: number, outcome: "sent" | "retry", at: Date): Promise<void> {
    await this.transaction(async (tx) => {
      if (outcome === "sent") return recordSent(tx, id, at);
      const row = await tx.outbox.findFirst({ where: { id, status: { in: ["sending", "failed"] } } });
      if (!row) throw new Error(`Outbox row ${id} is not stuck or failed.`);
      await tx.outbox.update({
        where: { id },
        data: { status: "pending", notBefore: at.toISOString(), attempts: row.status === "failed" ? 0 : row.attempts },
      });
    });
  }

  /** Runs `work` in one transaction, rolling back if it throws; see lockForWrite for how a busy database is waited for. */
  private transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lockForWrite(tx);
      return work(tx);
    });
  }

  /** Posts deleted later (e.g. by --remove-duplicates) drop out of the join. */
  private async toStored(row: ContactRecord): Promise<StoredContact> {
    return {
      id: row.id,
      contact: Contact.create({ email: row.email, name: row.name, status: row.status as ContactStatus }),
      posts: await postsOf(this.prisma, row.id),
      updatedAt: new Date(row.updatedAt),
    };
  }
}

/** Oldest due pending row of a queued contact: what claimNext picks and countDue counts. */
function due(now: Date, contactId?: number) {
  return { ...(contactId === undefined ? {} : { contactId }), status: "pending", notBefore: { lte: now.toISOString() }, contact: { status: "queued" } };
}

/** The contact of a row still in `draft`; throws otherwise. */
async function draftContact(tx: Tx, id: number): Promise<number> {
  const row = await tx.outbox.findFirst({ where: { id, status: "draft" }, select: { contactId: true } });
  if (!row) throw new Error(`Outbox row ${id} is not a draft.`);
  return row.contactId;
}

/** Changes the status only if it is still `from`; throws `Contact <id> is not <from>.` otherwise. */
async function moveContact(tx: Tx, id: number, from: ContactStatus, to: ContactStatus, at: Date): Promise<void> {
  const updated = await tx.contact.updateMany({ where: { id, status: from }, data: { status: to, updatedAt: at.toISOString() } });
  if (updated.count === 0) throw new Error(`Contact ${id} is not ${from}.`);
}

async function addEvent(tx: Tx, contactId: number, from: ContactStatus | null, to: ContactStatus, note: string | null, at: Date): Promise<void> {
  await tx.contactEvent.create({ data: { contactId, fromStatus: from, toStatus: to, note, at: at.toISOString() } });
}

/** sending → sent, the contact queued → emailed, and the event. Call inside a transaction. */
async function recordSent(tx: Tx, id: number, at: Date): Promise<void> {
  await fromSending(tx, id, { status: "sent", sentAt: at.toISOString() });
  const { contactId } = await tx.outbox.findUniqueOrThrow({ where: { id }, select: { contactId: true } });
  await moveContact(tx, contactId, "queued", "emailed", at);
  await addEvent(tx, contactId, "queued", "emailed", `sent #${id}`, at);
}

/** Applies `data` to a row only if it is `sending`; throws otherwise. */
async function fromSending(tx: Tx, id: number, data: Parameters<Tx["outbox"]["updateMany"]>[0]["data"]): Promise<void> {
  const updated = await tx.outbox.updateMany({ where: { id, status: "sending" }, data });
  if (updated.count === 0) throw new Error(`Outbox row ${id} is not being sent.`);
}

async function postsOf(db: Pick<PrismaClient, "contactPost" | "post">, contactId: number): Promise<ContactPostRef[]> {
  return (await draftPostsOf(db, contactId)).map(({ id, url }) => ({ id, url }));
}

/** The contact's posts, oldest first, with their text. */
async function draftPostsOf(db: Pick<PrismaClient, "contactPost" | "post">, contactId: number): Promise<DraftPost[]> {
  const links = await db.contactPost.findMany({ where: { contactId }, select: { postId: true } });
  const posts = await db.post.findMany({
    where: { id: { in: links.map((link) => link.postId) } },
    select: { id: true, postUrl: true, body: true },
    orderBy: { id: "asc" },
  });
  return posts.map((post) => ({ id: post.id, url: post.postUrl, body: post.body }));
}

function toOutboxRow(row: OutboxRecord): OutboxRow {
  return {
    id: row.id,
    contactId: row.contactId,
    kind: row.kind,
    to: row.toAddress,
    subject: row.subject,
    body: row.bodyText,
    messageId: row.messageId,
    status: row.status as OutboxStatus,
    attempts: row.attempts,
    notBefore: new Date(row.notBefore),
    lastError: row.lastError,
    sentAt: row.sentAt === null ? null : new Date(row.sentAt),
  };
}
