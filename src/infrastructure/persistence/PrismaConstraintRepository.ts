import type { Constraint, ConstraintRepository, ConstraintSource, NewConstraint } from "../../application/ConstraintRepository.js";
import { lockForWrite, type PrismaClient } from "./database.js";

/** Prisma implementation of ConstraintRepository on SQLite. Shares the posts database file (spec 017). */
export class PrismaConstraintRepository implements ConstraintRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findAll(): Promise<Constraint[]> {
    const rows = await this.prisma.constraint.findMany({ orderBy: { id: "asc" } });
    return rows.map((row) => ({
      id: row.id,
      phrase: row.phrase,
      source: row.source as ConstraintSource,
      active: row.active === 1,
      postId: row.postId,
      note: row.note,
      createdAt: new Date(row.createdAt),
    }));
  }

  async findActivePhrases(): Promise<string[]> {
    const rows = await this.prisma.constraint.findMany({ where: { active: 1 }, select: { phrase: true }, orderBy: { id: "asc" } });
    return rows.map((row) => row.phrase);
  }

  async add(constraint: NewConstraint, at: Date): Promise<"added" | "exists"> {
    return this.prisma.$transaction(async (tx) => {
      await lockForWrite(tx);
      if (constraint.phrase !== "" && (await tx.constraint.findFirst({ where: { phrase: constraint.phrase }, select: { id: true } }))) {
        return "exists";
      }
      await tx.constraint.create({ data: { ...constraint, active: constraint.active ? 1 : 0, createdAt: at.toISOString() } });
      return "added";
    });
  }

  async setActive(id: number, active: boolean): Promise<boolean> {
    const updated = await this.prisma.constraint.updateMany({ where: { id }, data: { active: active ? 1 : 0 } });
    return updated.count > 0;
  }
}
