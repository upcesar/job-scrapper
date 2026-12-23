import type { Post } from "../domain/Post.js";

/** Port: any job board page that shows a single post (spec 019). */
export interface PostPage {
  /** The post at `url`, or null when none can be read there. */
  read(url: string): Promise<Post | null>;
}
