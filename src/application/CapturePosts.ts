import type { Post } from "../domain/Post.js";
import { previewWords } from "../domain/previewWords.js";
import { remoteEligibility } from "../domain/remoteWork.js";
import { SearchQuery } from "../domain/SearchQuery.js";
import type { ConstraintRepository } from "./ConstraintRepository.js";
import type { Logger } from "./Logger.js";
import type { PostRepository } from "./PostRepository.js";
import type { SearchPage } from "./SearchPage.js";

export interface CaptureSummary {
  found: number;
  /** Discarded before saving (spec 007). */
  notJobOffers: number;
  /** Job offers discarded because they are not remote (spec 017). */
  notRemote: number;
  saved: number;
  duplicates: number;
}

const PREVIEW_WORDS = 4;

/** What one log line says about a post: who wrote it, when, and its first words, so it can be told apart without the full text. */
function describe(post: Post): { author: string | null; postedAt: string; preview: string } {
  return {
    author: post.authorName,
    postedAt: post.postedAt?.toISOString().slice(0, 10) ?? "unknown",
    preview: previewWords(post.body, PREVIEW_WORDS, true),
  };
}

/** Use case: search for the keywords and store every new remote job offer found. */
export class CapturePosts {
  constructor(
    private readonly searchPage: SearchPage,
    private readonly posts: PostRepository,
    private readonly constraints: ConstraintRepository,
    private readonly logger: Logger,
  ) {}

  async execute(keywords: string): Promise<CaptureSummary> {
    await this.searchPage.open(SearchQuery.create(keywords));
    const found = await this.searchPage.collectPosts();
    this.logger.info("Posts collected, checking each one", { found: found.length });

    const phrases = await this.constraints.findActivePhrases();
    let notJobOffers = 0;
    let notRemote = 0;
    let saved = 0;
    for (const post of found) {
      if (!post.jobOffer.isJobOffer) {
        notJobOffers++;
        this.logger.info("Post discarded: not a job offer", describe(post));
        continue;
      }

      const eligibility = remoteEligibility(post.body, phrases);
      if (!eligibility.remote) {
        notRemote++;
        this.logger.info("Post discarded: not remote", { ...describe(post), reason: eligibility.reason });
        continue;
      }

      const result = await this.posts.save(post);
      if (result === "saved") saved++;
      this.logger.info(result === "saved" ? "Post saved" : "Post duplicate", describe(post));
    }
    return { found: found.length, notJobOffers, notRemote, saved, duplicates: found.length - notJobOffers - notRemote - saved };
  }
}
