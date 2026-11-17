import type { Page } from "playwright";
import type { SearchPage } from "../../application/SearchPage.js";
import type { Post } from "../../domain/Post.js";
import type { SearchQuery } from "../../domain/SearchQuery.js";
import { parsePostBox, type RawPostBox } from "./linkedInPostBox.js";
import { linkedInSearchUrl } from "./linkedInSearchUrl.js";

const POST_BOX = '[role="listitem"][componentkey^="update-card-focus"]';
const MAX_SCROLLS = 10;
/** Human-paced, and long enough for the next batch of results to load. */
const SCROLL_PAUSE_MS = 2500;
const FIRST_RESULTS_TIMEOUT_MS = 15_000;

export class LinkedInSearchPage implements SearchPage {
  constructor(private readonly page: Page) {}

  async open(query: SearchQuery): Promise<void> {
    await this.page.goto(linkedInSearchUrl(query), { waitUntil: "domcontentloaded" });

    if (this.page.url().includes("/login") || this.page.url().includes("/authwall")) {
      console.log("Not signed in — log in to LinkedIn in the opened browser window...");
      await this.page.waitForURL("**/search/results/**", { timeout: 0 });
    }
  }

  async collectPosts(): Promise<Post[]> {
    const boxes = this.page.locator(POST_BOX);
    try {
      await boxes.first().waitFor({ timeout: FIRST_RESULTS_TIMEOUT_MS });
    } catch {
      return []; // No results for this search.
    }

    // LinkedIn may drop boxes that scroll out of view, so read after every scroll and merge by id.
    const seen = new Map<string, RawPostBox>();
    for (let scroll = 0; scroll <= MAX_SCROLLS; scroll++) {
      const sizeBefore = seen.size;
      for (const box of await boxes.evaluateAll(readBoxes)) seen.set(box.componentKey, box);
      if (scroll > 0 && seen.size === sizeBefore) break;

      // Results scroll inside an inner container, not the window, so bring the last box into view.
      // Done in one browser call because LinkedIn re-renders the list and detaches boxes mid-action.
      await this.page.evaluate((selector) => [...document.querySelectorAll(selector)].at(-1)?.scrollIntoView(), POST_BOX);
      await this.page.waitForTimeout(SCROLL_PAUSE_MS);
    }

    const now = new Date();
    return [...seen.values()].map((box) => parsePostBox(box, now)).filter((post) => post !== null);
  }
}

/** Runs in the browser: copies the raw strings out of each post box. */
function readBoxes(elements: Element[]): RawPostBox[] {
  return elements.map((el) => {
    // No helper functions in here: tsx would wrap them in a __name() call that doesn't exist in the page.
    const body = el.querySelector('[data-testid="expandable-text-box"]');
    const [reactions, comments, reposts] = [
      'button[aria-label^="Reaction button state"]',
      'button[aria-label="Comment"]',
      'button[aria-label="Repost"]',
    ].map((selector) => (el.querySelector(selector) as HTMLElement | null)?.innerText ?? "");
    return {
      componentKey: el.getAttribute("componentkey") ?? "",
      menuLabel: el.querySelector('button[aria-label^="Open control menu for post by"]')?.getAttribute("aria-label") ?? null,
      authorUrl: el.querySelector('a[href*="/in/"], a[href*="/company/"]')?.getAttribute("href") ?? null,
      headerLines: [...el.querySelectorAll("p")]
        .filter((p) => body !== null && !p.contains(body) && !!(p.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING))
        .map((p) => p.innerText),
      body: (body as HTMLElement | null)?.innerText ?? "",
      reactions: reactions ?? "",
      comments: comments ?? "",
      reposts: reposts ?? "",
      translationId: el.querySelector('[id^="translatable-commentary"]')?.id ?? null,
    };
  });
}
