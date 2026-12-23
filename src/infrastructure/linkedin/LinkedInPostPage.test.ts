import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import type { Logger } from "../../application/Logger.js";
import { LinkedInPostPage } from "./LinkedInPostPage.js";

const group = "https://www.linkedin.com/feed/update/urn:li:groupPost:104-7123/";
const quiet = () => {};
const logger: Logger = { debug: quiet, info: quiet, warn: quiet, error: quiet };

/** Mirrors the parts of a single post's page that are read; every name and address is made up. */
const article = `<main><div role="article" data-urn="urn:li:activity:999">
  <button aria-label="Open control menu for post by Example Group"></button>
  <a href="https://www.linkedin.com/groups/104?trk=x">Example Group</a>
  <span class="update-components-actor__title">Example Group</span>
  <span class="update-components-actor__description">Jane Doe • 2nd</span>
  <span class="update-components-actor__sub-description">20m • </span>
  <div class="update-components-update-v2__commentary">Hiring a .NET developer. Remote.<br>Send your CV to jobs@acme.io<br><span style="display:block">hashtag</span><span>#Hiring</span></div>
  <button aria-label="3 reactions">3</button>
</div>
<div class="comments"><div class="update-components-update-v2__commentary">other@evil.example</div></div></main>`;

let browser: Browser;
before(async () => (browser = await chromium.launch()));
after(async () => browser.close());

/** Serves `html` for every request, so nothing reaches LinkedIn; `movedTo` stands for a redirect. */
async function read(url: string, html: string, movedTo?: string, signedIn = true) {
  const context = await browser.newContext();
  // A signed-in session has this cookie; a signed-out visitor gets an ordinary page with no post, not a redirect.
  if (signedIn) await context.addCookies([{ name: "li_at", value: "x", domain: ".linkedin.com", path: "/" }]);
  const page = await context.newPage();
  const script = movedTo ? `<script>history.replaceState(null, "", "${movedTo}")</script>` : "";
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: script + html }));
  try {
    return await new LinkedInPostPage(page, logger, { waitForLogin: false, timeoutMs: 500 }).read(url);
  } finally {
    await context.close();
  }
}

test("reads a group post: the poster, the whole text and the address after redirects", async () => {
  const post = await read("https://www.linkedin.com/posts/a-activity-1-x", article, "/feed/update/urn:li:groupPost:104-7123/?x=1");

  assert.equal(post?.authorName, "Jane Doe");
  assert.equal(post?.body, "Hiring a .NET developer. Remote.\nSend your CV to jobs@acme.io\n\n#Hiring");
  assert.equal(post?.externalId, "urn:li:activity:999");
  assert.equal(post?.postUrl, group);
  assert.equal(post?.authorUrl, "https://www.linkedin.com/groups/104");
  assert.equal(post?.reactions, 3);
  assert.ok(post?.postedAt);
});

test("takes the name from the title on a post outside a group", async () => {
  const html = article
    .replaceAll("https://www.linkedin.com/groups/104?trk=x", "https://www.linkedin.com/in/john-roe")
    .replace('actor__title">Example Group<', 'actor__title">John Roe • 1st<')
    .replace(">Jane Doe • 2nd<", ">CTO at Acme<");

  assert.equal((await read(group, html))?.authorName, "John Roe");
});

test("returns null for a page without a post", async () => {
  assert.equal(await read(group, "<main><p>This post was removed.</p></main>"), null);
});

test("returns null when the link leads somewhere other than a post", async () => {
  assert.equal(await read(group, article, "/in/jane-doe/"), null);
});

test("says how to sign in when there is no session, even without a redirect", async () => {
  const message = "Not signed in to LinkedIn. Run `pnpm start --headed` once and sign in in the browser window.";

  await assert.rejects(read(group, "<main><p>Choose a language</p></main>", undefined, false), { message });
  await assert.rejects(read(group, "<p>Sign in</p>", "/authwall", false), { message });
});
