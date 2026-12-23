import type { Post } from "../domain/Post.js";

export type SaveResult = "saved" | "duplicate";

export interface ReclassifySummary {
  total: number;
  jobOffers: number;
}

export interface StoredPost {
  id: number;
  post: Post;
  /** The AI's verdict on remote work (spec 017); null when not judged. */
  aiRemote: boolean | null;
}

/** Port: where captured posts are stored. */
export interface PostRepository {
  /** Every stored post with its database id, oldest first (spec 008). */
  findAllWithIds(): Promise<StoredPost[]>;
  /** One stored post by its database id (spec 014), or null. */
  findById(id: number): Promise<StoredPost | null>;
  save(post: Post): Promise<SaveResult>;
  /** The stored post that `save` would call a copy of this one, or null (spec 019). */
  findCopy(post: Post): Promise<StoredPost | null>;
  /** Stores or clears the AI's verdict on remote work (spec 017). */
  setAiRemote(postId: number, verdict: boolean | null): Promise<void>;
  search(keywords: string): Promise<Post[]>;
  /** Every stored post, newest first. */
  findAll(): Promise<Post[]>;
  /** Deletes later copies of the same post, keeping the earliest. Returns the removed posts. */
  removeNearDuplicates(): Promise<Post[]>;
  /** Applies the current job-offer rule to every stored post (spec 006). */
  reclassify(): Promise<ReclassifySummary>;
  /** Deletes stored posts that the current job-offer rule rejects (spec 007). Returns the removed posts. */
  removeNonJobOffers(): Promise<Post[]>;
}
