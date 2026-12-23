import type { PostRepository, ReclassifySummary, SaveResult, StoredPost } from "../../application/PostRepository.js";
import type { Post as PostRecord } from "../../generated/prisma/client.js";
import { classifyPost } from "../../domain/classifyPost.js";
import { Post } from "../../domain/Post.js";
import { isNearDuplicate } from "../../domain/nearDuplicate.js";
import type { PrismaClient, Tx } from "./database.js";

/** Prisma implementation of PostRepository on SQLite; keyword search uses the posts_fts FTS5 table (raw SQL). */
export class PrismaPostRepository implements PostRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async save(post: Post): Promise<SaveResult> {
    return this.prisma.$transaction(async (tx) => {
      const bodies = await tx.post.findMany({ select: { body: true } });
      if (bodies.some((row) => isNearDuplicate(row.body, post.body))) return "duplicate";
      return (await insertPost(tx, post)) ? "saved" : "duplicate";
    });
  }

  async findCopy(post: Post): Promise<StoredPost | null> {
    const rows = await this.prisma.post.findMany({ orderBy: { id: "asc" } });
    const copy = rows.find(
      (row) =>
        (row.source === post.source && row.externalId === post.externalId) ||
        row.contentHash === post.contentHash ||
        isNearDuplicate(row.body, post.body),
    );
    return copy ? toStoredPost(copy) : null;
  }

  async reclassify(): Promise<ReclassifySummary> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.post.findMany({ select: { id: true, body: true } });
      let jobOffers = 0;

      for (const row of rows) {
        const { isJobOffer, signals } = classifyPost(row.body);
        if (isJobOffer) jobOffers++;
        await tx.post.update({ where: { id: row.id }, data: { isJobOffer: isJobOffer ? 1 : 0, jobSignals: signals.join(",") } });
      }
      return { total: rows.length, jobOffers };
    });
  }

  /** Keeps the earliest post of each group of near-duplicates and deletes the rest. */
  async removeNearDuplicates(): Promise<Post[]> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.post.findMany({ orderBy: { id: "asc" } });
      const kept: string[] = [];
      const removed: Post[] = [];

      for (const row of rows) {
        if (kept.some((body) => isNearDuplicate(body, row.body))) {
          await remove(tx, row.id);
          removed.push(toPost(row));
        } else {
          kept.push(row.body);
        }
      }
      return removed;
    });
  }

  /** Uses the current rule, not the stored flag, so no reclassify is needed after a rule change. */
  async removeNonJobOffers(): Promise<Post[]> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.post.findMany({ orderBy: { id: "asc" } });
      const removed: Post[] = [];

      for (const row of rows) {
        const post = toPost(row);
        if (post.jobOffer.isJobOffer) continue;
        await remove(tx, row.id);
        removed.push(post);
      }
      return removed;
    });
  }

  async search(keywords: string): Promise<Post[]> {
    const phrase = `"${keywords.replaceAll('"', '""')}"`;
    const matches = await this.prisma.$queryRaw<{ rowid: number }[]>`SELECT rowid FROM posts_fts WHERE posts_fts MATCH ${phrase}`;
    const rows = await this.prisma.post.findMany({
      where: { id: { in: matches.map((match) => Number(match.rowid)) } },
      orderBy: { id: "desc" },
    });
    return rows.map(toPost);
  }

  async findAllWithIds(): Promise<StoredPost[]> {
    const rows = await this.prisma.post.findMany({ orderBy: { id: "asc" } });
    return rows.map(toStoredPost);
  }

  async findById(id: number): Promise<StoredPost | null> {
    const row = await this.prisma.post.findUnique({ where: { id } });
    return row ? toStoredPost(row) : null;
  }

  async setAiRemote(postId: number, verdict: boolean | null): Promise<void> {
    await this.prisma.post.updateMany({ where: { id: postId }, data: { aiRemote: verdict === null ? null : Number(verdict) } });
  }

  async findAll(): Promise<Post[]> {
    const rows = await this.prisma.post.findMany({ orderBy: { id: "desc" } });
    return rows.map(toPost);
  }
}

/** Inserts unless the id or opening text is already stored (spec 002). Returns whether a row was added. Exported for tests. */
export async function insertPost(tx: Tx, post: Post): Promise<boolean> {
  const exists = await tx.post.findFirst({
    where: { OR: [{ source: post.source, externalId: post.externalId }, { contentHash: post.contentHash }] },
    select: { id: true },
  });
  if (exists) return false;

  const { id } = await tx.post.create({
    data: {
      source: post.source,
      externalId: post.externalId,
      contentHash: post.contentHash,
      authorName: post.authorName,
      authorUrl: post.authorUrl,
      authorHeadline: post.authorHeadline,
      postUrl: post.postUrl,
      body: post.body,
      postedAt: post.postedAt?.toISOString() ?? null,
      capturedAt: new Date().toISOString(),
      reactions: post.reactions,
      comments: post.comments,
      reposts: post.reposts,
      isJobOffer: post.jobOffer.isJobOffer ? 1 : 0,
      jobSignals: post.jobOffer.signals.join(","),
      lang: post.language,
    },
  });
  await tx.$executeRaw`INSERT INTO posts_fts (rowid, body, author_name) VALUES (${id}, ${post.body}, ${post.authorName ?? ""})`;
  return true;
}

function toStoredPost(row: PostRecord): StoredPost {
  return { id: row.id, post: toPost(row), aiRemote: row.aiRemote === null ? null : row.aiRemote === 1 };
}

/** Removes a post and its keyword-search entry. */
async function remove(tx: Tx, id: number): Promise<void> {
  await tx.post.delete({ where: { id } });
  await tx.$executeRaw`DELETE FROM posts_fts WHERE rowid = ${id}`;
}

function toPost(row: PostRecord): Post {
  return Post.create({
    source: row.source,
    externalId: row.externalId,
    body: row.body,
    authorName: row.authorName,
    authorUrl: row.authorUrl,
    authorHeadline: row.authorHeadline,
    postUrl: row.postUrl,
    postedAt: row.postedAt ? new Date(row.postedAt) : null,
    reactions: row.reactions,
    comments: row.comments,
    reposts: row.reposts,
  });
}
