import type { Post } from "../domain/Post.js";

export type SaveResult = "saved" | "duplicate";

/** Port: where captured posts are stored. */
export interface PostRepository {
  save(post: Post): Promise<SaveResult>;
  search(keywords: string): Promise<Post[]>;
  /** Every stored post, newest first. */
  findAll(): Promise<Post[]>;
  /** Deletes later copies of the same post, keeping the earliest. Returns the removed posts. */
  removeNearDuplicates(): Promise<Post[]>;
}
