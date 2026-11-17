import { test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { SearchQuery } from "../../domain/SearchQuery.js";
import { LinkedInSearchPage } from "./LinkedInSearchPage.js";

function fakePlaywrightPage(landingUrl: string) {
  const calls = { goto: [] as string[], waitForURL: [] as string[] };
  const page = {
    goto: async (url: string) => {
      calls.goto.push(url);
    },
    url: () => landingUrl,
    waitForURL: async (pattern: string) => {
      calls.waitForURL.push(pattern);
    },
  };
  return { page: page as unknown as Page, calls };
}

const query = SearchQuery.create(".net contracts");
const searchUrl =
  "https://www.linkedin.com/search/results/content/?keywords=.net%20contracts&origin=SWITCH_SEARCH_VERTICAL";

test("navigates to the LinkedIn search URL", async () => {
  const { page, calls } = fakePlaywrightPage(searchUrl);

  await new LinkedInSearchPage(page).open(query);

  assert.deepEqual(calls.goto, [searchUrl]);
});

test("does not wait when already signed in", async () => {
  const { page, calls } = fakePlaywrightPage(searchUrl);

  await new LinkedInSearchPage(page).open(query);

  assert.deepEqual(calls.waitForURL, []);
});

for (const landing of ["https://www.linkedin.com/login", "https://www.linkedin.com/authwall?trk=x"]) {
  test(`waits for search results after redirect to ${new URL(landing).pathname}`, async () => {
    const { page, calls } = fakePlaywrightPage(landing);

    await new LinkedInSearchPage(page).open(query);

    assert.deepEqual(calls.waitForURL, ["**/search/results/**"]);
  });
}
