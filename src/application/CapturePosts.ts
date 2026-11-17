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

/** Enough of a discarded post to notice a missed offer in the logs. */
const PREVIEW_LENGTH = 120;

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

    let notJobOffers = 0;
    let saved = 0;
    for (const post of found) {
      const { isJobOffer, signals } = post.jobOffer;
      if (!isJobOffer) {
        notJobOffers++;
        this.logger.debug("Discarded post: not a job offer", {
          externalId: post.externalId,
          author: post.authorName,
          signals: signals.join(","),
          preview: post.body.replace(/\s+/g, " ").slice(0, PREVIEW_LENGTH),
        });
        continue;
      }

      const result = await this.posts.save(post);
      if (result === "saved") saved++;
      this.logger.debug(result === "saved" ? "Saved post" : "Duplicate post", {
        externalId: post.externalId,
        author: post.authorName,
      });
    }
    return { found: found.length, notJobOffers, saved, duplicates: found.length - notJobOffers - saved };
  }
}
