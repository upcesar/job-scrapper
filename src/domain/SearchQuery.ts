export class SearchQuery {
  private constructor(readonly keywords: string) {}

  static create(keywords: string): SearchQuery {
    const trimmed = keywords.trim();
    if (!trimmed) throw new Error("Search keywords must not be empty.");
    return new SearchQuery(trimmed);
  }
}
