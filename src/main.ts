import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ApplyToLink } from "./application/ApplyToLink.js";
import { ApproveAllDrafts } from "./application/ApproveAllDrafts.js";
import { CapturePosts } from "./application/CapturePosts.js";
import type { OutboxRow, StoredContact } from "./application/ContactRepository.js";
import { GetPostDetail } from "./application/GetPostDetail.js";
import { MarkContact, parseContactStatus } from "./application/MarkContact.js";
import { PrepareDrafts } from "./application/PrepareDrafts.js";
import { ReviewDrafts } from "./application/ReviewDrafts.js";
import { SendOutbox } from "./application/SendOutbox.js";
import { SendTestEmail } from "./application/SendTestEmail.js";
import { SyncContacts } from "./application/SyncContacts.js";
import {
  argAfter,
  CONSTRAINT_ADD_USAGE,
  CONSTRAINT_SET_USAGE,
  HELP_TEXT,
  parseContactRef,
  pickCommand,
  POST_USAGE,
  wantsHelp,
  withoutSeparator,
} from "./cliArgs.js";
import { ManageConstraints } from "./application/ManageConstraints.js";
import { formatConstraints } from "./domain/formatConstraints.js";
import { formatContactPosts } from "./domain/formatContactPosts.js";
import { formatPostDetail } from "./domain/formatPostDetail.js";
import { formatSentList, type SentFilter } from "./domain/formatSentList.js";
import type { Post } from "./domain/Post.js";
import { launchBrowser } from "./infrastructure/browser/browser.js";
import { checkResume, loadEnv, readLlmConfig, readSameCompanyDays, readSendConfig } from "./infrastructure/config/env.js";
import { createSmtpMailSender } from "./infrastructure/email/SmtpMailSender.js";
import { LinkedInPostPage } from "./infrastructure/linkedin/LinkedInPostPage.js";
import { linkedInPostLink } from "./infrastructure/linkedin/linkedInPostLink.js";
import { LinkedInSearchPage } from "./infrastructure/linkedin/LinkedInSearchPage.js";
import { createEmailWriter } from "./infrastructure/llm/createEmailWriter.js";
import { ConsoleLogger, parseLogLevel } from "./infrastructure/logging/ConsoleLogger.js";
import { logFilePath, stderrAndFile } from "./infrastructure/logging/fileLog.js";
import { PrismaConstraintRepository } from "./infrastructure/persistence/PrismaConstraintRepository.js";
import { PrismaContactRepository } from "./infrastructure/persistence/PrismaContactRepository.js";
import { openDatabase, type PrismaClient } from "./infrastructure/persistence/database.js";
import { PrismaPostRepository } from "./infrastructure/persistence/PrismaPostRepository.js";
import { FileProfileSource } from "./infrastructure/profile/FileProfileSource.js";
import { TerminalDraftReviewer } from "./infrastructure/terminal/TerminalDraftReviewer.js";

const MARK_USAGE = 'Usage: pnpm start --mark <id|email> <status> ["note"]';
const RESOLVE_USAGE = "Usage: pnpm start --outbox-resolve <id> sent|retry";

const args = withoutSeparator(process.argv.slice(2));
// Set again once .env is loaded, since LOG_LEVEL and DB_PATH may come from it.
let logLevel = parseLogLevel(process.env.LOG_LEVEL);
// Every line also goes to logs/<UTC date>.txt (git-ignored), so a past run can be read back.
const writeLog = stderrAndFile(logFilePath("logs", new Date()));
const newLogger = (scope: string) => new ConsoleLogger(scope, logLevel, writeLog);
let logger = newLogger("main");
let DB_PATH = "data/posts.db";

/** Every failure ends the same way: one line, the stack only at debug level, exit code 1 (spec 010). */
function fail(error: unknown): void {
  logger.error("Run failed", { error: error instanceof Error ? error.message : String(error) });
  if (error instanceof Error && error.stack) logger.debug(error.stack);
  process.exitCode = 1;
}
process.on("unhandledRejection", fail);
process.on("uncaughtException", fail);

// Help comes before .env is read, so it works even when the settings are broken.
if (wantsHelp(args)) {
  console.log(HELP_TEXT);
  process.exit(0);
}

let prisma: PrismaClient | undefined;
try {
  // Settings come from a git-ignored .env when it exists; only the commands that need a value read it (spec 009).
  const envWarnings = loadEnv();
  logLevel = parseLogLevel(process.env.LOG_LEVEL);
  logger = newLogger("main");
  for (const problem of envWarnings) logger.warn(".env warning", { problem });
  DB_PATH = process.env.DB_PATH?.trim() || "data/posts.db";

  const command = pickCommand(args);
  prisma = await openDatabase(DB_PATH);
  const repository = new PrismaPostRepository(prisma);
  const contacts = new PrismaContactRepository(prisma);
  const constraints = new PrismaConstraintRepository(prisma);

  switch (command) {
    case "--remove-duplicates": {
      const removed = await repository.removeNearDuplicates();
      for (const post of removed) logger.info("Removed duplicate", { externalId: post.externalId, author: post.authorName });
      logger.info("Duplicate cleanup finished", { removed: removed.length });
      break;
    }
    case "--remove-non-job-offers": {
      const removed = await repository.removeNonJobOffers();
      for (const post of removed) {
        logger.info("Removed non-job-offer", { externalId: post.externalId, author: post.authorName, signals: post.jobOffer.signals.join(",") });
      }
      logger.info("Non-job-offer cleanup finished", { removed: removed.length });
      break;
    }
    case "--reclassify":
      logger.info("Reclassify finished", { ...(await repository.reclassify()) });
      break;
    case "--saved-data": {
      const posts = await repository.findAll();
      logger.debug("Loaded saved posts", { count: posts.length, db: DB_PATH });
      printPosts(posts);
      break;
    }
    case "--sync-contacts":
      await new SyncContacts(repository, contacts, newLogger("contacts")).execute();
      break;
    case "--contacts": {
      const filter = argAfter(args, "--contacts");
      printContacts(await contacts.findAll(filter === undefined ? undefined : parseContactStatus(filter)));
      break;
    }
    case "--contact": {
      const ref = parseContactRef(argAfter(args, "--contact"));
      const stored = "id" in ref ? await contacts.findById(ref.id) : await contacts.findByEmail(ref.email);
      const showPosts = args.includes("--posts");
      if (!stored) {
        throw new Error(
          showPosts ? "Contact not found." : "id" in ref ? `No contact with id ${ref.id}.` : `No contact with e-mail ${ref.email}.`,
        );
      }
      if (showPosts) {
        const byId = new Map((await repository.findAllWithIds()).map((row) => [row.id, row.post]));
        const posts = stored.posts.flatMap((link) => {
          const post = byId.get(link.id);
          return post ? [{ id: link.id, postedAt: post.postedAt, body: post.body }] : [];
        });
        console.log(formatContactPosts({ id: stored.id, name: stored.contact.name, email: stored.contact.email, posts }));
      } else {
        printContact(stored, await contacts.history(stored.id));
      }
      break;
    }
    case "--post": {
      const id = parseId(argAfter(args, "--post"), POST_USAGE);
      const detail = await new GetPostDetail(repository, contacts).execute(id);
      if (!detail) throw new Error("Post not found.");
      console.log(formatPostDetail(detail));
      break;
    }
    case "--mark": {
      const ref = parseContactRef(argAfter(args, "--mark"), MARK_USAGE);
      let id: number;
      if ("id" in ref) {
        id = ref.id;
      } else {
        const found = await contacts.findByEmail(ref.email);
        if (!found) throw new Error(`No contact with e-mail ${ref.email}.`);
        id = found.id;
      }
      const status = argAfter(args, "--mark", 2);
      if (status === undefined) throw new Error(MARK_USAGE);
      const result = await new MarkContact(contacts, newLogger("contacts")).execute(
        id,
        status,
        argAfter(args, "--mark", 3),
      );
      console.log(`Contact ${result.id} ${result.email}: ${result.from} → ${result.to}`);
      break;
    }
    case "--prepare": {
      // Read the settings first, so a missing key stops the run before anything changes.
      const drafter = createDrafter(repository, contacts, constraints);
      await new SyncContacts(repository, contacts, newLogger("contacts")).execute();
      await drafter.execute();
      break;
    }
    case "--review": {
      const reviewer = new TerminalDraftReviewer();
      try {
        const summary = await new ReviewDrafts(contacts, reviewer, newLogger("review")).execute();
        if (summary.approved + summary.skipped + summary.never + summary.remaining === 0) {
          console.log("No drafts to review. Run `pnpm start --prepare` first.");
        }
      } finally {
        reviewer.close();
      }
      break;
    }
    case "--approve-all":
      await new ApproveAllDrafts(contacts, newLogger("review")).execute();
      break;
    case "--send": {
      // Settings and the resume are checked before connecting, so a typo stops the run before anything changes.
      const summary = await createOutboxSender(contacts).execute();
      if (summary.stoppedBy === "auth") process.exitCode = 1;
      break;
    }
    case "--outbox":
      printOutbox(await contacts.listOutbox(["pending", "sending", "failed"]));
      break;
    case "--outbox-resolve": {
      const id = parseId(argAfter(args, "--outbox-resolve"), RESOLVE_USAGE);
      const outcome = argAfter(args, "--outbox-resolve", 2);
      if (outcome !== "sent" && outcome !== "retry") throw new Error(RESOLVE_USAGE);
      await contacts.resolveOutbox(id, outcome, new Date());
      console.log(`Outbox row ${id}: ${outcome}.`);
      break;
    }
    case "--sent": {
      const filter: SentFilter = args.includes("--failed") ? "failed" : args.includes("--success") ? "success" : "all";
      const statuses = { all: ["sent", "failed"], success: ["sent"], failed: ["failed"] } as const;
      console.log(formatSentList(await contacts.listOutbox(statuses[filter]), filter));
      break;
    }
    case "--test-email": {
      const address = argAfter(args, "--test-email");
      if (address === undefined) throw new Error("Usage: pnpm start --test-email <address>");
      const config = readSendConfig();
      const resume = checkResume(config.resumePath);
      const messageId = await new SendTestEmail({
        sender: createSmtpMailSender(config.smtp),
        settings: { from: { name: config.fromName, address: config.smtp.user }, resume, caps: config.caps, delay: config.delay },
        clock: () => new Date(),
        newId: randomUUID,
        logger: newLogger("send"),
      }).execute(address);
      console.log(
        `Test e-mail sent to ${address.trim()} (Message-ID ${messageId}). ` +
          "Open it in Gmail → ⋮ → Show original and check SPF, DKIM and DMARC say PASS.",
      );
      break;
    }
    case "--test-llm": {
      const config = readLlmConfig();
      const ping = await createEmailWriter(config).ping("Hello! Reply with one short sentence.");
      console.log(`${config.provider} ${config.model} replied: ${ping.reply || "(empty reply)"}`);
      console.log(`Tokens: ${ping.inputTokens} in, ${ping.outputTokens} out.`);
      break;
    }
    case "--constraints":
      console.log(formatConstraints(await new ManageConstraints(constraints, repository).list()));
      break;
    case "--constraint-add": {
      const phrase = argAfter(args, "--constraint-add");
      if (phrase === undefined) throw new Error(CONSTRAINT_ADD_USAGE);
      console.log(`Added "${await new ManageConstraints(constraints, repository).add(phrase)}".`);
      break;
    }
    case "--constraint-set": {
      const id = parseId(argAfter(args, "--constraint-set"), CONSTRAINT_SET_USAGE);
      const state = argAfter(args, "--constraint-set", 2);
      if (state !== "on" && state !== "off") throw new Error(CONSTRAINT_SET_USAGE);
      const result = await new ManageConstraints(constraints, repository).set(id, state === "on");
      const again = state === "off" ? ` ${result.cleared} post(s) will be judged again.` : "";
      console.log(`Constraint ${id} ("${result.phrase}") is ${state}.${again}`);
      break;
    }
    case "--direct-link": {
      // The link and every setting are checked before a browser opens (spec 019).
      const { url } = linkedInPostLink(argAfter(args, "--direct-link"));
      const drafter = createDrafter(repository, contacts, constraints);
      const sender = createOutboxSender(contacts);
      await applyToLink(url, { repository, contacts, constraints, drafter, sender });
      break;
    }
    case null:
      await capture(repository, constraints);
      break;
  }
} catch (error) {
  fail(error);
} finally {
  await prisma?.$disconnect();
}

async function capture(repository: PrismaPostRepository, constraints: PrismaConstraintRepository): Promise<void> {
  const keywords = args.find((arg) => !arg.startsWith("--")) ?? ".NET contracts";
  const headless = !args.includes("--headed");
  const startedAt = Date.now();
  logger.info("Capture started", { keywords, headless, logLevel });

  const context = await launchBrowser({ headless });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const searchPage = new LinkedInSearchPage(page, newLogger("linkedin"), { waitForLogin: !headless });
    const summary = await new CapturePosts(searchPage, repository, constraints, newLogger("capture")).execute(keywords);
    logger.info("Capture finished", { ...summary, durationMs: Date.now() - startedAt });
  } finally {
    await context.close();
  }
}

/** Checks the AI settings and the resume, then builds the use case that writes drafts. */
function createDrafter(repository: PrismaPostRepository, contacts: PrismaContactRepository, constraints: PrismaConstraintRepository): PrepareDrafts {
  const writer = createEmailWriter(readLlmConfig());
  // The AI takes every fact about you from the resume, so a missing or wrong file stops the run here.
  const resumePath = process.env.RESUME_PATH?.trim();
  if (!resumePath) throw new Error('Missing RESUME_PATH in .env. See "Settings (.env)" in the README.');
  const resumePdf = readFileSync(checkResume(resumePath).path).toString("base64");
  return new PrepareDrafts(
    contacts,
    repository,
    constraints,
    new FileProfileSource(),
    writer,
    newLogger("drafts"),
    undefined,
    resumePdf,
    readSameCompanyDays(),
  );
}

/** Checks the mailbox settings and the resume, then builds the use case that sends the outbox. */
function createOutboxSender(contacts: PrismaContactRepository): SendOutbox {
  const config = readSendConfig();
  const resume = checkResume(config.resumePath);
  return new SendOutbox({
    contacts,
    sender: createSmtpMailSender(config.smtp),
    settings: { from: { name: config.fromName, address: config.smtp.user }, resume, caps: config.caps, delay: config.delay },
    clock: () => new Date(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random: Math.random,
    newId: randomUUID,
    logger: newLogger("send"),
  });
}

async function applyToLink(
  url: string,
  deps: {
    repository: PrismaPostRepository;
    contacts: PrismaContactRepository;
    constraints: PrismaConstraintRepository;
    drafter: PrepareDrafts;
    sender: SendOutbox;
  },
): Promise<void> {
  const { repository, contacts, constraints, drafter, sender } = deps;
  const headless = !args.includes("--headed");

  const outcome = await new ApplyToLink({
    // The browser is closed as soon as the post is read, so none stays open during the review.
    page: {
      async read(link) {
        const context = await launchBrowser({ headless });
        try {
          const page = context.pages()[0] ?? (await context.newPage());
          return await new LinkedInPostPage(page, newLogger("linkedin"), { waitForLogin: !headless }).read(link);
        } finally {
          await context.close();
        }
      },
    },
    posts: repository,
    contacts,
    constraints,
    drafter,
    review: async (contactId) => {
      const reviewer = new TerminalDraftReviewer();
      try {
        await new ReviewDrafts(contacts, reviewer, newLogger("review")).execute(contactId);
      } finally {
        reviewer.close();
      }
    },
    send: (contactId) => sender.execute(contactId),
    logger: newLogger("apply"),
    now: () => new Date(),
  }).execute(url);

  console.log(outcome.kind === "sent" ? "E-mail sent." : outcome.reason);
  if (outcome.kind === "failed") process.exitCode = 1;
}

function parseId(value: string | undefined, usage: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error(usage);
  return id;
}

function contactLine({ id, contact, posts, updatedAt }: StoredContact): string {
  return [
    `#${id}`.padEnd(5),
    contact.status.padEnd(15),
    contact.email.padEnd(36),
    (contact.name ?? "—").padEnd(28),
    `${posts.length} post${posts.length === 1 ? "" : "s"}`.padEnd(8),
    updatedAt.toISOString().slice(0, 10),
  ].join(" ");
}

function printContacts(all: StoredContact[]): void {
  if (all.length === 0) {
    console.log("No contacts yet. Run `pnpm start --sync-contacts`.");
    return;
  }
  for (const stored of all) console.log(contactLine(stored));
  console.log(`${all.length} contacts.`);
}

function printContact(stored: StoredContact, history: Awaited<ReturnType<PrismaContactRepository["history"]>>): void {
  console.log(contactLine(stored));
  for (const post of stored.posts) console.log(`  ${post.url ?? `post #${post.id}`}`);
  console.log("History:");
  for (const event of history) {
    console.log(`  ${event.at.toISOString().slice(0, 16).replace("T", " ")}  ${event.from ?? "—"} → ${event.to}${event.note ? `  ${event.note}` : ""}`);
  }
}

function printOutbox(rows: OutboxRow[]): void {
  if (rows.length === 0) {
    console.log("Nothing waiting in the outbox.");
    return;
  }
  for (const row of rows) {
    console.log(
      [
        `#${row.id}`.padEnd(5),
        (row.status === "sending" ? "stuck" : row.status).padEnd(8),
        `${row.attempts}x`.padEnd(3),
        row.notBefore.toISOString().slice(0, 16).replace("T", " "),
        row.to.padEnd(36),
        row.subject.slice(0, 40).padEnd(40),
        row.lastError ?? "",
      ].join(" "),
    );
  }
  console.log(`${rows.length} rows.`);
}

function printPosts(posts: Post[]): void {
  if (posts.length === 0) {
    console.log("No job offers saved yet. Run `pnpm start` to capture some.");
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
