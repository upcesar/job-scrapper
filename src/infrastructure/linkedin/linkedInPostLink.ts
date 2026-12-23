export const DIRECT_LINK_USAGE = 'Usage: pnpm start --direct-link "<post link>"';

const POST_PATHS = [
  /^\/feed\/update\/urn:li:(activity|ugcPost|share):\d+\/?$/,
  /^\/feed\/update\/urn:li:groupPost:\d+-\d+\/?$/,
  // What "Copy link to post" gives: /posts/<author>_<words>-activity-<id>-<code>
  /^\/posts\/[^/]*[-_](activity|ugcPost|share)-\d+-[^/]+\/?$/,
];
/** LinkedIn's short links; where one leads is only known after opening it. */
const SHORT_PATH = /^\/p\/[\w-]+\/?$/;

/** The address to open for a link to one post, without query (spec 019). Throws the usage line for anything else. */
export function linkedInPostLink(value: string | undefined): { url: string } {
  const link = parse(value);
  if (!link || !(isPost(link) || (link.hostname === "lnkd.in" && SHORT_PATH.test(link.pathname)))) {
    throw new Error(DIRECT_LINK_USAGE);
  }
  return { url: `${link.origin}${link.pathname}` };
}

/** True for the address of a post itself; false for a short link, whose target is unknown. */
export function isLinkedInPostUrl(url: string): boolean {
  const link = parse(url);
  return link !== null && isPost(link);
}

function parse(value: string | undefined): URL | null {
  const link = URL.parse(value?.trim() ?? "");
  return link?.protocol === "https:" ? link : null;
}

function isPost({ hostname, pathname }: URL): boolean {
  const linkedIn = hostname === "linkedin.com" || hostname.endsWith(".linkedin.com");
  return linkedIn && POST_PATHS.some((path) => path.test(pathname));
}
