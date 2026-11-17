import { CapturePosts } from "./application/CapturePosts.js";
import type { Post } from "./domain/Post.js";
import { launchBrowser } from "./infrastructure/browser/browser.js";
import { LinkedInSearchPage } from "./infrastructure/linkedin/LinkedInSearchPage.js";
import { SqlitePostRepository } from "./infrastructure/persistence/SqlitePostRepository.js";

const DB_PATH = "data/posts.db";

const args = process.argv.slice(2);
const repository = new SqlitePostRepository(DB_PATH);

if (args.includes("--saved-data")) {
  printPosts(await repository.findAll());
} else {
  const keywords = args.find((arg) => !arg.startsWith("--")) ?? ".NET contracts";

  const context = await launchBrowser();
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const summary = await new CapturePosts(new LinkedInSearchPage(page), repository).execute(keywords);
    console.log(`Found ${summary.found} posts: ${summary.saved} saved, ${summary.duplicates} duplicates.`);
  } finally {
    await context.close();
  }
}

function printPosts(posts: Post[]): void {
  if (posts.length === 0) {
    console.log("No posts saved yet. Run `npm start` to capture some.");
    return;
  }

  for (const post of posts) {
    console.log("─".repeat(80));
    console.log(`${post.authorName ?? "Unknown author"}${post.authorHeadline ? ` — ${post.authorHeadline}` : ""}`);
    console.log(
      `Posted: ${post.postedAt?.toISOString().slice(0, 10) ?? "unknown"} · ` +
        `${post.reactions} reactions · ${post.comments} comments · ${post.reposts} reposts`,
    );
    if (post.authorUrl) console.log(`Author: ${post.authorUrl}`);
    if (post.postUrl) console.log(`Post:   ${post.postUrl}`);
    console.log(`\n${post.body}\n`);
  }
  console.log(`${posts.length} saved posts.`);
}
