import { normalizePhrase, postContainsPhrase } from "../domain/remoteWork.js";
import type { Constraint, ConstraintRepository } from "./ConstraintRepository.js";
import type { PostRepository } from "./PostRepository.js";

/** Use case: list, add and switch the blocking phrases of the remote rule (spec 017). */
export class ManageConstraints {
  constructor(
    private readonly constraints: ConstraintRepository,
    private readonly posts: PostRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  list(): Promise<Constraint[]> {
    return this.constraints.findAll();
  }

  /** Adds an active phrase of the user's own and returns it as stored. */
  async add(phrase: string): Promise<string> {
    const normalized = normalizePhrase(phrase);
    if (normalized === "") throw new Error("The phrase must not be empty.");
    const result = await this.constraints.add(
      { phrase: normalized, source: "user", active: true, postId: null, note: null },
      this.now(),
    );
    if (result === "exists") throw new Error(`"${normalized}" is already in the table.`);
    return normalized;
  }

  /** Turning a row off also clears the AI's "not remote" verdicts it stands for, so those posts are judged again. */
  async set(id: number, active: boolean): Promise<{ phrase: string; cleared: number }> {
    const row = (await this.constraints.findAll()).find((found) => found.id === id);
    if (!row) throw new Error(`No constraint with id ${id}.`);
    if (active && row.phrase === "") throw new Error(`Constraint ${id} has no phrase and cannot be turned on.`);
    await this.constraints.setActive(id, active);
    if (active) return { phrase: row.phrase, cleared: 0 };

    const affected = (await this.posts.findAllWithIds()).filter(
      (stored) => stored.aiRemote === false && (stored.id === row.postId || postContainsPhrase(stored.post.body, row.phrase)),
    );
    for (const stored of affected) await this.posts.setAiRemote(stored.id, null);
    return { phrase: row.phrase, cleared: affected.length };
  }
}
