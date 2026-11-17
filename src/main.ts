import { CapturePosts } from "./application/CapturePosts.js";
import type { Post } from "./domain/Post.js";
import { launchBrowser } from "./infrastructure/browser/browser.js";
import { LinkedInSearchPage } from "./infrastructure/linkedin/LinkedInSearchPage.js";
import { ConsoleLogger, parseLogLevel } from "./infrastructure/logging/ConsoleLogger.js";
import { SqlitePostRepository } from "./infrastructure/persistence/SqlitePostRepository.js";

const DB_PATH = "data/posts.db";

const args = process.argv.slice(2);
const logLevel = parseLogLevel(process.env.LOG_LEVEL);
const logger = new ConsoleLogger("main", logLevel);

try {
  const repository = new SqlitePostRepository(DB_PATH);

  if (args.includes("--remove-duplicates")) {
    const removed = await repository.removeNearDuplicates();
    for (const post of removed) logger.info("Removed duplicate", { externalId: post.externalId, author: post.authorName });
    logger.info("Duplicate cleanup finished", { removed: removed.length });
  } else if (args.includes("--remove-non-job-offers")) {
    const removed = await repository.removeNonJobOffers();
    for (const post of removed) {
      logger.info("Removed non-job-offer", { externalId: post.externalId, author: post.authorName, signals: post.jobOffer.signals.join(",") });
    }
    logger.info("Non-job-offer cleanup finished", { removed: removed.length });
  } else if (args.includes("--reclassify")) {
    logger.info("Reclassify finished", { ...(await repository.reclassify()) });
  } else if (args.includes("--saved-data")) {
    const posts = await repository.findAll();
    logger.debug("Loaded saved posts", { count: posts.length, db: DB_PATH });
    printPosts(posts);
  } else {
    await capture(repository);
  }
} catch (error) {
  logger.error("Run failed", { error: error instanceof Error ? error.message : String(error) });
  if (error instanceof Error && error.stack) logger.debug(error.stack);
  process.exitCode = 1;
}

async function capture(repository: SqlitePostRepository): Promise<void> {
  const keywords = args.find((arg) => !arg.startsWith("--")) ?? ".NET contracts";
  const headless = !args.includes("--headed");
  const startedAt = Date.now();
  logger.info("Capture started", { keywords, headless, logLevel });

  const context = await launchBrowser({ headless });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const searchPage = new LinkedInSearchPage(page, new ConsoleLogger("linkedin", logLevel), { waitForLogin: !headless });
    const summary = await new CapturePosts(searchPage, repository, new ConsoleLogger("capture", logLevel)).execute(keywords);
    logger.info("Capture finished", { ...summary, durationMs: Date.now() - startedAt });
  } finally {
    await context.close();
  }
}

function printPosts(posts: Post[]): void {
  if (posts.length === 0) {
    console.log("No job offers saved yet. Run `npm start` to capture some.");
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
    console.log(`Signals: ${post.jobOffer.signals.join(", ")}`);
    console.log(`\n${post.body}\n`);
  }
  console.log(`${posts.length} saved job offers.`);
}
