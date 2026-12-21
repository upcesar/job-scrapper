# 019 – Plan: apply to one post from its link

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Tick the steps in [tasks.md](tasks.md).

**Goal:** `pnpm start -- --direct-link "<post link>"` takes one LinkedIn post to a reviewed, sent CV.

**Architecture:** A new use case, `ApplyToLink`, reads the post through a new `PostPage` port, saves it, and reuses drafting, review and sending, each given a way to work on one contact. LinkedIn link parsing and page reading stay in `infrastructure/linkedin/`; `main.ts` wires it.

**Tech Stack:** TypeScript (ESM), Playwright, Prisma on SQLite, `node:test`.

**Spec:** [spec.md](spec.md)

## Global Constraints

- No new settings and no new dependencies. No database migration.
- Usage line, verbatim: `Usage: pnpm start --direct-link "<post link>"`
- Nothing is sent without approval at the review screen, and only this post's contact is drafted, reviewed or sent.
- A stop by a rule (not a job offer, not remote, no address, repeat, status) exits with code 0. A failure (bad link, unreadable post, sign-in, AI or mailbox error) exits with code 1.
- Layering as in [the constitution](../constitution.md); `pnpm test` and `pnpm typecheck` pass after every task.
- Tests and fixtures use made-up names, addresses and posts. A real page or link is never committed.
- Work on branch `spec-019-direct-link`. Commit with `git -c user.email=upcesar@users.noreply.github.com commit` (GitHub rejects the private address), with no co-author line.
- Adding a method to a port means adding it, as `notUsed`, to that port's fakes in the existing tests.

## Constitution check
- [x] Layering respected (domain → application → infrastructure)
- [x] New external access sits behind a port (`PostPage`)
- [x] No credentials or scraped data committed

## Review Focus
1. A link from "Copy link to post", with tracking parameters → accepted and cleaned (Task 2).
2. An e-mail address in a **comment** under the post → never used; only the post's own text is read (Task 6).
3. A deleted, restricted or text-less post → `Could not read the post.`, exit 1, nothing saved (Tasks 5 and 6).
4. The stored copy of the post has a different address from the linked one → stop and name both posts, send nothing (Task 5).
5. A `lnkd.in` short link that leads somewhere other than a post → `Could not read the post.`; a profile or job listing address → the usage line (Tasks 2 and 6).

## Changes by layer
| Layer | Files | Change |
| --- | --- | --- |
| domain | none | |
| application | `ApplyToLink.ts`, `PostPage.ts` (new); `PostRepository.ts`, `ContactRepository.ts`, `PrepareDrafts.ts`, `ReviewDrafts.ts`, `SendOutbox.ts` | New use case and port; one-contact scope |
| infrastructure | `linkedin/linkedInPostLink.ts`, `linkedin/LinkedInPostPage.ts` (new); both Prisma repositories | Link parsing, page reader, `findCopy`, scoped claim |
| main.ts | `main.ts`, `cliArgs.ts` | The command |

## Testing strategy
Link parsing, repository methods and use cases are unit tested. The page reader is tested against a made-up HTML fixture. One manual run with a real link checks the whole flow.

---

### Task 1: Find out how a single post's page is built (done)

## Single post page

Checked on 2026-12-21 with the user's link, a `lnkd.in/p/…` short link that redirects to `/feed/update/urn:li:groupPost:{group}-{post}/`. The page uses an older layout than search results: none of the search selectors match, except the menu label.

| What | Selector, inside the article |
| --- | --- |
| Article (the only one; comments not shown to a non-member) | `main div[role="article"][data-urn]` |
| Body | `.update-components-update-v2__commentary` |
| Poster's name and degree, e.g. `Jane Doe • 2nd` | `.update-components-actor__description` on a group post (`__title` there holds the group) |
| Relative time, e.g. `20m •` | `.update-components-actor__sub-description` |
| Author link (group posts: the group) | first `a[href*="/in/"], a[href*="/company/"], a[href*="/groups/"]` |
| Reactions | `button[aria-label$="reaction"], button[aria-label$="reactions"]` |
| Menu | `button[aria-label^="Open control menu for post by"]` names the **group**, not the poster |

- `data-urn` (`urn:li:activity:{id}`) is the external id, whatever form the link had.
- `innerText` of the body puts `hashtag`, sometimes on its own line, before every `#`; remove it.
- The signed-in user's own profile card is on the page, so every selector must be scoped to the article.
- **Not checked:** a post outside a group. Its name is expected in `.update-components-actor__title`. Ask the user for such a link before the manual run in Task 7.

### Task 2: Accept a post link, and the command flag

**Files:**
- Create: `src/infrastructure/linkedin/linkedInPostLink.ts`, `linkedInPostLink.test.ts`
- Modify: `src/cliArgs.ts`, `src/cliArgs.test.ts`

**Interfaces — produces:**
- `linkedInPostLink(value: string | undefined): { url: string }` — the address to open, without query; throws `Error(DIRECT_LINK_USAGE)`
- `isLinkedInPostUrl(url: string): boolean` — true for a feed, group or `/posts/` address, false for a short link; Task 6 checks the address after redirects with it
- `DIRECT_LINK_USAGE` exported from `linkedInPostLink.ts`; `"--direct-link"` in `COMMAND_FLAGS`

- [ ] **Step 1: Write the failing tests**

```ts
test("accepts feed, group and short links", () => {
  for (const url of [
    "https://www.linkedin.com/feed/update/urn:li:ugcPost:7123/",
    "https://www.linkedin.com/feed/update/urn:li:groupPost:104-7123/",
    "https://lnkd.in/p/abC123",
  ]) {
    assert.deepEqual(linkedInPostLink(url), { url });
  }
  assert.equal(isLinkedInPostUrl("https://www.linkedin.com/feed/update/urn:li:groupPost:104-7123/"), true);
  assert.equal(isLinkedInPostUrl("https://lnkd.in/p/abC123"), false);
});

test("accepts a copied post link and drops the tracking", () => {
  assert.deepEqual(linkedInPostLink("https://www.linkedin.com/posts/jane-doe_hiring-activity-7123-AbCd?utm_source=share&rcm=x"), {
    url: "https://www.linkedin.com/posts/jane-doe_hiring-activity-7123-AbCd",
  });
});

test("rejects anything that is not a single LinkedIn post", () => {
  for (const value of [
    undefined,
    "",
    "not a link",
    "https://lnkd.in/abc",
    "https://lnkd.in.evil.example/p/abc",
    "https://www.linkedin.com/in/jane-doe/",
    "https://www.linkedin.com/jobs/view/7123/",
    "https://evil.example/posts/a-activity-7123-x",
    "https://linkedin.com.evil.example/feed/update/urn:li:activity:7123/",
    "http://www.linkedin.com/feed/update/urn:li:activity:7123/",
  ]) {
    assert.throws(() => linkedInPostLink(value), { message: 'Usage: pnpm start --direct-link "<post link>"' });
  }
});

// cliArgs.test.ts
test("--direct-link is a command", () => {
  assert.equal(pickCommand(["--direct-link", "https://x", "--headed"]), "--direct-link");
  assert.throws(() => pickCommand(["--direct-link", "https://x", "--send"]), /one command per run/);
});
```

- [ ] **Step 2:** Run `pnpm test`; the new tests fail.
- [ ] **Step 3:** Implement. `https` only. Hosts `linkedin.com` or `*.linkedin.com`, with paths `/feed/update/urn:li:{activity|ugcPost|share}:{digits}`, `/feed/update/urn:li:groupPost:{digits}-{digits}` and `/posts/…-{activity|ugcPost|share}-{digits}-…`; or host `lnkd.in` with path `/p/{code}`. Add the command and its two `HELP_TEXT` lines.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` pass.
- [ ] **Step 5:** Commit `Accept a single post's link (spec 019)`.

### Task 3: Storage for one post and one contact

**Files:**
- Modify: `src/application/PostRepository.ts`, `ContactRepository.ts`; `src/infrastructure/persistence/PrismaPostRepository.ts`, `PrismaContactRepository.ts`; their tests

**Interfaces — produces:**
- `PostRepository.findCopy(post: Post): Promise<StoredPost | null>` — the stored post with the same source and external id, the same content hash, or a near-duplicate text
- `ContactRepository.countDue(now: Date, contactId?: number)`
- `ContactRepository.claimNext(now: Date, messageId: string, contactId?: number)`

- [ ] **Step 1: Write the failing tests** (`jobPost`, `setup`, `jane`, `at` are the existing helpers)

```ts
// PrismaPostRepository.test.ts
test("findCopy finds the stored copy under another id, and null for a new post", async () => {
  const { prisma } = await tempDatabase();
  const posts = new PrismaPostRepository(prisma);
  const body = "Hiring a .NET developer. Location: Remote. Send your CV to jobs@acme.io";
  await posts.save(Post.create({ source: "linkedin", externalId: "a", body }));

  assert.equal((await posts.findCopy(Post.create({ source: "linkedin", externalId: "b", body })))?.id, 1);
  assert.equal(await posts.findCopy(Post.create({ source: "linkedin", externalId: "c", body: "Another text" })), null);
});

// PrismaContactRepository.test.ts
test("claimNext and countDue can be limited to one contact", async () => {
  const { contacts } = await setup();
  await contacts.link(jane(), 1, at);
  await contacts.link(Contact.create({ email: "hr@other.io" }), 2, at);
  for (const [id, to] of [[1, "jobs@acme.io"], [2, "hr@other.io"]] as const) {
    const draft = await contacts.createDraft(id, { to, subject: "S", body: "B" }, { language: "en", warnings: [] }, at);
    await contacts.approveDraft(draft, { to, subject: "S", body: "B" }, at);
  }

  assert.equal(await contacts.countDue(at, 2), 1);
  assert.equal((await contacts.claimNext(at, "<m@x>", 2))?.contactId, 2);
  assert.equal(await contacts.claimNext(at, "<n@x>", 2), null);
  assert.equal(await contacts.countDue(at), 1);
});
```

- [ ] **Step 2:** Run `pnpm test`; they fail.
- [ ] **Step 3:** Implement. `due(now, contactId?)` adds `contactId` to the filter; `findCopy` reuses `isNearDuplicate` and `toStoredPost`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` pass.
- [ ] **Step 5:** Commit `Find a stored copy and claim one contact's e-mail (spec 019)`.

### Task 4: Draft, review and send for one contact

**Files:**
- Modify: `src/application/PrepareDrafts.ts`, `ReviewDrafts.ts`, `SendOutbox.ts` and their tests

**Interfaces — consumes:** Task 3's `contactId` parameters. **Produces:**
```ts
export type PrepareOneResult =
  | { kind: "drafted" }
  | { kind: "repeat"; reason: RepeatReason; otherContactId: number }
  | { kind: "rejected"; reason: string };

PrepareDrafts.executeFor(contactId: number, postId: number): Promise<PrepareOneResult>  // contact is `new`
ReviewDrafts.execute(contactId?: number): Promise<ReviewSummary>
SendOutbox.execute(contactId?: number): Promise<SendSummary>
```

- [ ] **Step 1: Write the failing tests**
  - PrepareDrafts: extend the `run` helper to expose the use case. Cases:
    - `"executeFor drafts from the given post only"`: contacts 1 and 2 are `new`, contact 1 has posts 1 and 2; `executeFor(1, 2)` returns `{ kind: "drafted" }`, one prompt that contains `Post 2.`, `drafts.length === 1`.
    - `"executeFor skips a repeat without an AI call"`: history has an `emailed` contact with the same address; `kind === "repeat"`, `prompts.length === 0`.
    - `"executeFor rejects a blocked post without an AI call"`: `phrases: ["on site"]`; `kind === "rejected"`, `prompts.length === 0`.
    - `"executeFor reports the AI's not-remote verdict"`: reply `onsite`; `kind === "rejected"`, `reason === "judged not remote"`, `drafts.length === 0`.
  - ReviewDrafts: `execute(2)` over `[draft(1), draft(2)]` shows only id 2, with `index: 1, total: 1`.
  - SendOutbox: with `fakeContacts([{ contactId: 7 }, { contactId: 8 }])`, `execute(8)` sends one mail and row 1 stays `pending`; a stuck row of contact 7 is not counted. Make the fake's `countDue` and `claimNext` honor `contactId`.
- [ ] **Step 2:** Run `pnpm test`; they fail.
- [ ] **Step 3:** Implement. `executeFor` builds the same `Run` as `execute`, then applies `repeatSkip`, `rejection` and `writeFrom` to that one post, keeping the `Contact #<id>: …` error wrapping of `attempt`. Behavior without an id is unchanged. The caps stay global.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` pass.
- [ ] **Step 5:** Commit `Draft, review and send for one contact (spec 019)`.

### Task 5: The `ApplyToLink` use case

**Files:**
- Create: `src/application/PostPage.ts`, `ApplyToLink.ts`, `ApplyToLink.test.ts`

**Interfaces — consumes:** Tasks 3 and 4. **Produces:**
```ts
export interface PostPage { read(url: string): Promise<Post | null>; }

export type ApplyOutcome = { kind: "sent" } | { kind: "stopped"; reason: string } | { kind: "failed"; reason: string };

interface Deps {
  page: PostPage;
  posts: PostRepository;
  contacts: ContactRepository;
  constraints: ConstraintRepository;
  drafter: Pick<PrepareDrafts, "executeFor">;
  review: (contactId: number) => Promise<void>;
  send: (contactId: number) => Promise<SendSummary>;
  logger: Logger;
  now: () => Date;
}
export class ApplyToLink { constructor(deps: Deps); execute(url: string): Promise<ApplyOutcome>; }
```

**Order:** read → job-offer rule → `remoteEligibility` with the active phrases → `save`, or `findCopy` when a duplicate → first address of the stored post → `link` → act on the status → after review, re-read the contact and send only if `queued`.

- [ ] **Step 1: Write the failing tests**, one per row, with fakes recording the calls to `save`, `drafter`, `review` and `send`:

| Given | Outcome | Must hold |
| --- | --- | --- |
| page returns `null` | `failed`, `Could not read the post.` | nothing saved |
| not a job offer | `stopped`, `Not a job offer.` | nothing saved, no draft |
| blocking phrase | `stopped`, reason starts `Not remote:` | nothing saved |
| no address | `stopped`, `The post has no e-mail address. Saved as post #1.` | saved, no contact |
| stored copy has another address | `stopped`, names both addresses and the post id | no link, no send |
| `new`, approved | `sent` | `drafter(1, 1)`, `review(1)`, `send(1)` in that order |
| drafter returns `repeat` or `rejected` | `stopped` with the reason | no review |
| `new`, skipped or quit at review | `stopped`, `Nothing sent: contact #1 is <status>.` | no send |
| `drafted` | `sent` after approval | no drafter call |
| `queued`, row pending and due | `sent` | no drafter, no review |
| `queued`, row not yet due | `stopped`, names the time | no send |
| `queued`, row `sending` or `failed` | `stopped`, names `--outbox-resolve <rowId> sent\|retry` | no send |
| `emailed` (and `do_not_contact`) | `stopped`, names the status | no draft, review or send |
| send returns `stoppedBy: "auth"` or `failed: 1` | `failed` | |
| send returns a cap or `deferred: 1` | `stopped`, says the e-mail is still waiting | |

- [ ] **Step 2:** Run `pnpm test`; they fail.
- [ ] **Step 3:** Implement. Outbox rows come from `listOutbox(["pending", "sending", "failed"])`, filtered by `contactId`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` pass.
- [ ] **Step 5:** Commit `Apply to one post from its link (spec 019)`.

### Task 6: Read the post's page

**Files:**
- Create: `src/infrastructure/linkedin/LinkedInPostPage.ts`, `LinkedInPostPage.test.ts`

**Interfaces — consumes:** `PostPage`, `isLinkedInPostUrl`, `parsePostBox`, the selectors in "Single post page". **Produces:**
`new LinkedInPostPage(page: Page, logger: Logger, options: { waitForLogin: boolean })`, implementing `PostPage`.

- [ ] **Step 1: Write the failing tests.** Load a made-up fixture that mirrors Task 1's structure with `page.setContent`, routed so no request reaches LinkedIn:
  - for a group post, `authorName` is the poster (not the group), the body is whole with `#` not `hashtag#`, `externalId` is the `data-urn` and `postUrl` is the address after redirects;
  - a redirect to an address that `isLinkedInPostUrl` rejects returns `null`;
  - a comment holding `other@evil.example` is not in `body`;
  - a page without a post box returns `null`;
  - a `/login` or `/authwall` redirect with `waitForLogin: false` throws `Not signed in to LinkedIn. Run \`pnpm start --headed\` once and sign in in the browser window.`
- [ ] **Step 2:** Run `pnpm test`; they fail.
- [ ] **Step 3:** Implement. Copy the raw strings into a `RawPostBox` (`componentKey` = `data-urn`, `menuLabel` = null, `headerLines` = poster's name without the degree, then the time), parse with `parsePostBox`, then set `postUrl`. No helper functions inside `evaluate` (see the note in `LinkedInSearchPage.ts`).
- [ ] **Step 4:** `pnpm test && pnpm typecheck` pass.
- [ ] **Step 5:** Commit `Read a single LinkedIn post (spec 019)`.

### Task 7: Wire the command and document it

**Files:**
- Modify: `src/main.ts`, `README.md`, `specs/README.md`, `specs/019-direct-link/spec.md`, `tasks.md`

**Interfaces — consumes:** everything above.

- [ ] **Step 1:** Add `case "--direct-link"`. Before any browser: `linkedInPostLink`, `readLlmConfig`, `RESUME_PATH` + `checkResume`, `readSendConfig`, `readSameCompanyDays`. The `page` dependency opens the browser and closes it inside `read`, so none stays open during review. A `failed` outcome sets `process.exitCode = 1`; every outcome prints one line. Share the send settings with `--send` rather than copying them.
- [ ] **Step 2:** `pnpm test && pnpm typecheck` pass. `pnpm start -- --direct-link nonsense` prints the usage line, exit 1.
- [ ] **Step 3:** Add the command to the README (command list and project structure).
- [ ] **Step 4:** Manual run with the user's link on a **copy** of the database (`DB_PATH`), quitting at review. Then run it again and confirm the same draft appears. Sending a real e-mail is the user's action.
- [ ] **Step 5:** After the user's send succeeds, tick the acceptance criteria and mark the spec Implemented. Commit `Add --direct-link (spec 019)`.

## Risks and alternatives
- **Only a group post's page has been seen.** An ordinary post may differ in the author's name; it is checked before the manual run.
- **A later `--send` also sends an e-mail left waiting** by a direct-link run. Intended: it is a normal outbox row.
- Rejected: saving the post and running `pnpm outreach`, and a separate pipeline (see the spec).
