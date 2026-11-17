import { test } from "node:test";
import assert from "node:assert/strict";
import { SearchQuery } from "../../domain/SearchQuery.js";
import { linkedInSearchUrl } from "./linkedInSearchUrl.js";

test("builds the LinkedIn content search URL", () => {
  const url = new URL(linkedInSearchUrl(SearchQuery.create(".NET contracts")));

  assert.equal(url.origin + url.pathname, "https://www.linkedin.com/search/results/content/");
  assert.equal(url.searchParams.get("keywords"), ".NET contracts");
  assert.equal(url.searchParams.get("origin"), "SWITCH_SEARCH_VERTICAL");
});

test("rejects empty keywords", () => {
  assert.throws(() => SearchQuery.create("   "));
});

test("encodes spaces as %20", () => {
  assert.equal(
    linkedInSearchUrl(SearchQuery.create(".net contracts")),
    "https://www.linkedin.com/search/results/content/?keywords=.net%20contracts&origin=SWITCH_SEARCH_VERTICAL",
  );
});
