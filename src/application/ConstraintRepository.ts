export type ConstraintSource = "seed" | "ai" | "user";

export interface NewConstraint {
  /** Normalized text that marks a post as not remote; empty when the AI gave none. */
  phrase: string;
  source: ConstraintSource;
  active: boolean;
  /** The post the AI took the phrase from. */
  postId: number | null;
  /** Why the phrase was left off. */
  note: string | null;
}

export interface Constraint extends NewConstraint {
  id: number;
  createdAt: Date;
}

/** Port: the blocking phrases of the remote rule (spec 017). */
export interface ConstraintRepository {
  /** Ordered by id. */
  findAll(): Promise<Constraint[]>;
  /** Ordered by id. */
  findActivePhrases(): Promise<string[]>;
  /** A non-empty phrase is stored once; rows with an empty phrase are always added. */
  add(constraint: NewConstraint, at: Date): Promise<"added" | "exists">;
  /** False when there is no row with this id. */
  setActive(id: number, active: boolean): Promise<boolean>;
}
