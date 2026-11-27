export interface DraftReviewScreen {
  index: number;
  total: number;
  to: string;
  contactName: string | null;
  language: string;
  posts: { id: number; url: string | null; body: string }[];
  warnings: string[];
  /** Why the last edit or approval failed. */
  notice?: string;
  subject: string;
  body: string;
}

const SEPARATOR = "─".repeat(80);

/** One draft on the `--review` screen: the posts with their full text as stored (spec 016), then the e-mail. */
export function formatDraftReview(screen: DraftReviewScreen): string {
  const { warnings, notice } = screen;
  return [
    "",
    SEPARATOR,
    `Draft ${screen.index} of ${screen.total} → ${screen.to} (${screen.contactName ?? "no name"}) [${screen.language}]`,
    ...screen.posts.flatMap((post) => [`  ${post.url ?? `post #${post.id}`}`, "", post.body, ""]),
    SEPARATOR,
    ...warnings.map((warning) => `! ${warning}`),
    ...(notice ? [`! ${notice}`] : []),
    "",
    `Subject: ${screen.subject}`,
    "",
    screen.body,
    "",
  ].join("\n");
}
