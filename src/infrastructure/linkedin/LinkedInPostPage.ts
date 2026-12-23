import type { Page } from "playwright";
import type { Logger } from "../../application/Logger.js";
import type { PostPage } from "../../application/PostPage.js";
import { Post } from "../../domain/Post.js";
import { parsePostBox, type RawPostBox } from "./linkedInPostBox.js";
import { isLinkedInPostUrl } from "./linkedInPostLink.js";

/** A single post's page is laid out unlike the search results (spec 019). */
const ARTICLE = 'main div[role="article"][data-urn]';
const BODY = ".update-components-update-v2__commentary";
const POST_TIMEOUT_MS = 15_000;

export interface LinkedInPostPageOptions {
  /** True when a visible window lets the user sign in; headless runs fail fast instead. */
  waitForLogin: boolean;
  timeoutMs?: number;
}

export class LinkedInPostPage implements PostPage {
  constructor(
    private readonly page: Page,
    private readonly logger: Logger,
    private readonly options: LinkedInPostPageOptions,
  ) {}

  async read(url: string): Promise<Post | null> {
    this.logger.info("Opening post", { url });
    await this.page.goto(url, { waitUntil: "domcontentloaded" });

    // A signed-out visitor may get a login redirect or just a page without the post, so the session itself is checked.
    if (!(await this.signedIn())) {
      if (!this.options.waitForLogin) {
        throw new Error("Not signed in to LinkedIn. Run `pnpm start --headed` once and sign in in the browser window.");
      }
      this.logger.warn("Not signed in — log in to LinkedIn in the opened browser window. Waiting...");
      while (!(await this.signedIn())) await this.page.waitForTimeout(1000);
      this.logger.info("Signed in");
      await this.page.goto(url, { waitUntil: "domcontentloaded" });
    }

    // A short link is only checked here, once it has led somewhere.
    const address = new URL(this.page.url());
    const postUrl = `${address.origin}${address.pathname}`;
    if (!isLinkedInPostUrl(postUrl)) {
      this.logger.warn("The link does not lead to a post", { url: postUrl });
      return null;
    }

    const article = this.page.locator(ARTICLE).first();
    try {
      await article.locator(BODY).first().waitFor({ timeout: this.options.timeoutMs ?? POST_TIMEOUT_MS });
    } catch {
      this.logger.warn("No post text appeared on the page", { url: postUrl });
      return null;
    }

    const raw = await article.evaluate(readArticle, BODY);
    const post = parsePostBox(raw.box, new Date());
    // The lines above the text may lack a name, in which case the time must not be taken for one.
    return post && Post.create({ ...post, authorName: raw.name || null, postUrl });
  }

  private async signedIn(): Promise<boolean> {
    const cookies = await this.page.context().cookies("https://www.linkedin.com");
    return cookies.some((cookie) => cookie.name === "li_at" && cookie.value !== "");
  }
}

/** Runs in the browser: copies the raw strings out of the post, and nothing outside it (comments, the user's own card). */
function readArticle(el: Element, bodySelector: string): { name: string; box: RawPostBox } {
  // No helper functions in here: tsx would wrap them in a __name() call that doesn't exist in the page.
  // On a group post the title (and the menu) name the group, and the description line holds the poster.
  const authorUrl = el.querySelector('a[href*="/in/"], a[href*="/company/"], a[href*="/groups/"]')?.getAttribute("href") ?? null;
  const line = authorUrl?.includes("/groups/") ? "description" : "title";
  const actor = el.querySelector(`.update-components-actor__${line}`) as HTMLElement | null;
  const shown = (actor?.querySelector('[aria-hidden="true"]') as HTMLElement | null) ?? actor;
  const name = (shown?.innerText ?? "").split("\n")[0]!.split("•")[0]!.trim();
  const time = (el.querySelector(".update-components-actor__sub-description") as HTMLElement | null)?.innerText ?? "";
  const body = (el.querySelector(bodySelector) as HTMLElement | null)?.innerText ?? "";
  return {
    name,
    box: {
      componentKey: el.getAttribute("data-urn") ?? "",
      menuLabel: null,
      authorUrl,
      headerLines: [name, time.trim()],
      // Screen readers are told "hashtag" before each "#", which may come out on its own line.
      body: body.replace(/hashtag\s*#/g, "#"),
      reactions: el.querySelector('button[aria-label$="reaction"], button[aria-label$="reactions"]')?.getAttribute("aria-label") ?? "",
      comments: "",
      reposts: "",
      translationId: null,
    },
  };
}
