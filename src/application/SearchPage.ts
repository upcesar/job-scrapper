import type { Post } from "../domain/Post.js";
import type { SearchQuery } from "../domain/SearchQuery.js";

/** Port: any job board search page the scrapper can open and read posts from. */
export interface SearchPage {
  open(query: SearchQuery): Promise<void>;
  /** Scrolls through the open results and returns the posts found. */
  collectPosts(): Promise<Post[]>;
}
