import { createHash } from "node:crypto";
import { classifyPost, type JobOfferClassification } from "./classifyPost.js";
import { detectLanguage, type Language } from "./detectLanguage.js";

/** How much of the normalized text identifies a post, so copies with an extra trailing line still match. */
const FINGERPRINT_LENGTH = 200;

export interface PostProps {
  source: string;
  externalId: string;
  body: string;
  authorName?: string | null;
  authorUrl?: string | null;
  authorHeadline?: string | null;
  postUrl?: string | null;
  postedAt?: Date | null;
  reactions?: number;
  comments?: number;
  reposts?: number;
}

export class Post {
  private constructor(
    readonly source: string,
    readonly externalId: string,
    readonly body: string,
    readonly authorName: string | null,
    readonly authorUrl: string | null,
    readonly authorHeadline: string | null,
    readonly postUrl: string | null,
    readonly postedAt: Date | null,
    readonly reactions: number,
    readonly comments: number,
    readonly reposts: number,
  ) {}

  static create(props: PostProps): Post {
    const source = props.source.trim();
    const externalId = props.externalId.trim();
    const body = props.body.trim();
    if (!source) throw new Error("Post source must not be empty.");
    if (!externalId) throw new Error("Post external id must not be empty.");
    if (!body) throw new Error("Post body must not be empty.");

    return new Post(
      source,
      externalId,
      body,
      props.authorName ?? null,
      props.authorUrl ?? null,
      props.authorHeadline ?? null,
      props.postUrl ?? null,
      props.postedAt ?? null,
      props.reactions ?? 0,
      props.comments ?? 0,
      props.reposts ?? 0,
    );
  }

  /** Whether the text offers a job, and the evidence found (spec 006). */
  get jobOffer(): JobOfferClassification {
    return classifyPost(this.body);
  }

  /** The language the post is written in (spec 009). */
  get language(): Language {
    return detectLanguage(this.body);
  }

  /** Hash of the start of the text, used to detect the same job posted twice. */
  get contentHash(): string {
    const normalized = this.body.toLowerCase().replace(/\s+/g, " ").trim().slice(0, FINGERPRINT_LENGTH);
    return createHash("sha256").update(normalized).digest("hex");
  }
}
