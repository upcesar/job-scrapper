import type { SearchQuery } from "../../domain/SearchQuery.js";

const BASE_URL = "https://www.linkedin.com/search/results/content/";

/** Content (posts) search only, not job listings. */
export function linkedInSearchUrl(query: SearchQuery): string {
  const keywords = encodeURIComponent(query.keywords);
  return `${BASE_URL}?keywords=${keywords}&origin=SWITCH_SEARCH_VERTICAL`;
}
