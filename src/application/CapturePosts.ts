import { SearchQuery } from "../domain/SearchQuery.js";
import type { Logger } from "./Logger.js";
import type { PostRepository } from "./PostRepository.js";
import type { SearchPage } from "./SearchPage.js";

export interface CaptureSummary {
  found: number;
  saved: number;
  duplicates: number;
  /** Saved posts that the job-offer rule accepts (spec 006). */
  savedJobOffers: number;
}

/** Use case: search for the keywords and store every new post found. */
export class CapturePosts {
  constructor(
    private readonly searchPage: SearchPage,
    private readonly posts: PostRepository,
    private readonly logger: Logger,
  ) {}

  async execute(keywords: string): Promise<CaptureSummary> {
    await this.searchPage.open(SearchQuery.create(keywords));
    const found = await this.searchPage.collectPosts();

    let saved = 0;
    let savedJobOffers = 0;
    for (const post of found) {
      const result = await this.posts.save(post);
      const { isJobOffer } = post.jobOffer;
      if (result === "saved") {
        saved++;
        if (isJobOffer) savedJobOffers++;
      }
      this.logger.debug(result === "saved" ? "Saved post" : "Duplicate post", {
        externalId: post.externalId,
        author: post.authorName,
        jobOffer: isJobOffer,
      });
    }
    return { found: found.length, saved, duplicates: found.length - saved, savedJobOffers };
  }
}
