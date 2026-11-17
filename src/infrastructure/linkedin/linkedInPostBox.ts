import { Post } from "../../domain/Post.js";

/** Raw strings read from one post box on the search results page. */
export interface RawPostBox {
  componentKey: string;
  menuLabel: string | null;
  authorUrl: string | null;
  /** Text of the lines above the body: name, connection degree, headline, relative time. */
  headerLines: string[];
  body: string;
  reactions: string;
  comments: string;
  reposts: string;
  translationId: string | null;
}

const CARD_KEY_PREFIX = "update-card-focus";
const MENU_LABEL_PREFIX = "Open control menu for post by ";
const RELATIVE_TIME = /^(\d+)\s*(mo|yr|s|m|h|d|w|y)\b/;
const UGC_POST_ID = /userGeneratedContentId=(\d+)/;
/** The full text is already in the box; only the expand button's label is noise. */
const MORE_BUTTON = /\s*…\s*more\s*$/;

const MINUTE = 60_000;
const UNIT_MS: Record<string, number> = {
  s: 1000,
  m: MINUTE,
  h: 60 * MINUTE,
  d: 24 * 60 * MINUTE,
  w: 7 * 24 * 60 * MINUTE,
  mo: 30 * 24 * 60 * MINUTE,
  y: 365 * 24 * 60 * MINUTE,
  yr: 365 * 24 * 60 * MINUTE,
};

/** Returns null for boxes without text, such as reposts with no commentary. */
export function parsePostBox(box: RawPostBox, now: Date): Post | null {
  const body = box.body.replace(MORE_BUTTON, "").trim();
  if (!body) return null;

  const lines = box.headerLines.map((line) => line.trim()).filter(Boolean);
  const authorName = box.menuLabel?.replace(MENU_LABEL_PREFIX, "").trim() || lines[0] || null;
  const timeIndex = lines.findIndex((line) => RELATIVE_TIME.test(line));
  const beforeTime = timeIndex > 0 ? lines[timeIndex - 1] : undefined;
  const ugcPostId = box.translationId?.match(UGC_POST_ID)?.[1];

  return Post.create({
    source: "linkedin",
    externalId: box.componentKey.replace(CARD_KEY_PREFIX, ""),
    body,
    authorName,
    authorUrl: box.authorUrl?.split("?")[0] ?? null,
    authorHeadline: beforeTime && beforeTime !== authorName && !beforeTime.startsWith("•") ? beforeTime : null,
    postUrl: ugcPostId ? `https://www.linkedin.com/feed/update/urn:li:ugcPost:${ugcPostId}/` : null,
    postedAt: timeIndex >= 0 ? relativeTimeToDate(lines[timeIndex]!, now) : null,
    reactions: parseCount(box.reactions),
    comments: parseCount(box.comments),
    reposts: parseCount(box.reposts),
  });
}

/** "1,234" → 1234, "1.2K" → 1200, blank → 0. */
export function parseCount(text: string): number {
  const match = text.replaceAll(",", "").match(/([\d.]+)\s*([KM])?/i);
  if (!match) return 0;
  const multiplier = { K: 1_000, M: 1_000_000 }[match[2]?.toUpperCase() ?? ""] ?? 1;
  return Math.round(Number(match[1]) * multiplier);
}

function relativeTimeToDate(text: string, now: Date): Date {
  const [, amount, unit] = text.match(RELATIVE_TIME)!;
  return new Date(now.getTime() - Number(amount) * UNIT_MS[unit!]!);
}
