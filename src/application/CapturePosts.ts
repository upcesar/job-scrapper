import type { Post } from "../domain/Post.js";
import { SearchQuery } from "../domain/SearchQuery.js";
import type { Logger } from "./Logger.js";
import type { PostRepository } from "./PostRepository.js";
import type { SearchPage } from "./SearchPage.js";

export interface CaptureSummary {
  found: number;
  /** Discarded before saving (spec 007). */
  notJobOffers: number;
  saved: number;
  duplicates: number;
}

const PREVIEW_WORDS = 4;

/** What one log line says about a post: who wrote it, when, and its first words, so it can be told apart without the full text. */
function describe(post: Post): { author: string | null; postedAt: string; preview: string } {
  const words = post.body.split(/\s+/).filter(Boolean);
  return {
    author: post.authorName,
    postedAt: post.postedAt?.toISOString().slice(0, 10) ?? "unknown",
    preview: `${words.slice(0, PREVIEW_WORDS).join(" ")}...`,
  };
}

/** Use case: search for the keywords and store every new job offer found. */
export class CapturePosts {
  constructor(
    private readonly searchPage: SearchPage,
    private readonly posts: PostRepository,
    private readonly logger: Logger,
  ) {}

  async execute(keywords: string): Promise<CaptureSummary> {
    await this.searchPage.open(SearchQuery.create(keywords));
    const found = await this.searchPage.collectPosts();
    this.logger.info("Posts collected, checking each one", { found: found.length });

    let notJobOffers = 0;
    let saved = 0;
    for (const post of found) {
      if (!post.jobOffer.isJobOffer) {
        notJobOffers++;
        this.logger.info("Post discarded: not a job offer", describe(post));
        continue;
      }

      const result = await this.posts.save(post);
      if (result === "saved") saved++;
      this.logger.info(result === "saved" ? "Post saved" : "Post duplicate", describe(post));
    }
    return { found: found.length, notJobOffers, saved, duplicates: found.length - notJobOffers - saved };
  }
}
