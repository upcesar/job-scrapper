import type { Post } from "./Post.js";

export interface PostDetail {
  id: number;
  post: Post;
  /** Contacts found in this post, ordered by id. */
  contacts: { id: number; name: string | null; email: string }[];
}

const LABEL_WIDTH = "author url:".length;

/** The `--post <id>` output (spec 014): one line per field, the linked contacts, then the full text as stored. */
export function formatPostDetail({ id, post, contacts }: PostDetail): string {
  const field = (label: string, value: string | number | null) => `${`${label}:`.padEnd(LABEL_WIDTH)} ${value ?? "-"}`;
  const { isJobOffer, signals } = post.jobOffer;

  const lines = [
    field("post", id),
    field("author", post.authorName),
    field("headline", post.authorHeadline),
    field("author url", post.authorUrl),
    field("post url", post.postUrl),
    field("posted", post.postedAt?.toISOString().slice(0, 10) ?? "unknown"),
    field("reactions", post.reactions),
    field("comments", post.comments),
    field("reposts", post.reposts),
    field("language", post.language),
    field("job offer", `${isJobOffer ? "yes" : "no"}${signals.length > 0 ? ` (${signals.join(", ")})` : ""}`),
  ];

  if (contacts.length === 0) {
    lines.push(field("contacts", "none"));
  } else {
    lines.push("contacts:", ...contacts.map((contact) => `  ${contact.id} - ${contact.name ?? "-"} - ${contact.email}`));
  }
  lines.push("", post.body);
  return lines.join("\n");
}
