# 017 – Remote-only offers and tailored e-mails: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Progress is ticked in [tasks.md](tasks.md); steps here use checkbox syntax.

**Goal:** Capture and e-mail only fully remote job offers, learn blocking phrases from the AI, and write drafts that follow each post, spending no tokens on posts or drafts that don't need them.

**Architecture:** A pure remote rule in `domain` checks a post against active phrases stored in a new `constraints` table; capture and `--prepare` both call it. The one drafting call now returns a verdict, the post's needs and the matching resume facts before the e-mail, and `PrepareDrafts` records verdicts, learns phrases and rewrites or cancels unsent drafts.

**Tech Stack:** TypeScript (strict, ESM), `node:test`, Prisma 7 on SQLite, `@anthropic-ai/sdk`. No new dependency.

**Spec:** [spec.md](spec.md). Read it with this plan.

## Global Constraints
- [../constitution.md](../constitution.md): `domain` imports nothing from `application` or `infrastructure`; `application` imports only `domain`; `main.ts` is the only composition root.
- `pnpm test` and `pnpm typecheck` pass at the end of every task. Baseline: 369 tests, all passing.
- Commit after each task on branch `017-remote-only`, never on `main`. End each message with the session's attribution line.
- Capture, `--constraints*` and every command that needs no `.env` today still need none.
- No test or step calls the real AI. The real run (Task 9) needs the user's approval first and runs on a copy of the database.
- Never delete a stored post. `--review`, `--approve-all`, `--send`, `--mark`, `--reclassify` and `--remove-non-job-offers` don't change.
- Test posts are invented. Nothing from `data/` is committed.
- Match the code around it: one-line errors, comments that name the spec.

## Review Focus
1. Styled or typographic text (`𝐑𝐞𝐦𝐨𝐭𝐞`, `On‑site` with a non-breaking hyphen, `100% REMOTAS`) is read like plain text. Task 1.
2. A phrase with regex characters, or `C#` next to the word remote, matches literally and removes no words. Task 1.
3. A phrase never matches across a line break (`3 days` / `Remote`). Task 1.
4. The AI returns the phrase wrapped in quotes or ending in a period: it is cleaned, then judged. Task 2.
5. A drafted contact whose posts were deleted by a cleanup command gets its draft cancelled, not left approvable. Task 8.

## Files

| File | Responsibility | Task |
| ---- | -------------- | ---- |
| `src/domain/remoteRules.ts` (new) | Word lists and limits, as data | 1, 2 |
| `src/domain/remoteWork.ts` (new) | The remote rule and phrase matching | 1 |
| `src/domain/learnedPhrase.ts` (new) | Whether an AI phrase may become active | 2 |
| `prisma/migrations/20261127000000_remote_only/migration.sql` (new), `prisma/schema.prisma` | Table, columns, seeds | 3 |
| `src/application/ConstraintRepository.ts` (new), `src/infrastructure/persistence/PrismaConstraintRepository.ts` (new) | The constraints port and its Prisma version | 3 |
| `PostRepository.ts`, `PrismaPostRepository.ts` | The AI verdict on a post | 3 |
| `ContactRepository.ts`, `PrismaContactRepository.ts` | Draft fingerprint, rewrite, cancel | 4 |
| `CapturePosts.ts` | Capture filter | 5 |
| `src/application/ManageConstraints.ts` (new), `src/domain/formatConstraints.ts` (new), `cliArgs.ts`, `main.ts` | The three commands | 6 |
| `buildEmailPrompt.ts`, `checkEmailStyle.ts`, `EmailWriter.ts`, `AnthropicEmailWriter.ts` | The new AI contract | 7 |
| `src/domain/draftFingerprint.ts` (new), `PrepareDrafts.ts`, `main.ts` | The new `--prepare` flow | 8 |
| `README.md`, `specs/README.md`, `spec.md` | Docs and status | 9 |

---

### Task 1: The remote rule

**Files:** Create `src/domain/remoteRules.ts`, `src/domain/remoteWork.ts`, `src/domain/remoteWork.test.ts`.

**Interfaces — Produces:**
```ts
export type RemoteEligibility = { remote: true } | { remote: false; reason: string };
/** NFKC, lower case, every dash as "-", ’ as ', runs of spaces and tabs as one space (line breaks kept), trimmed. */
export function normalizePhrase(text: string): string;
/** Whole-word, literal match of `phrase` in the normalized post with hashtags removed. An empty phrase matches nothing. */
export function postContainsPhrase(body: string, phrase: string): boolean;
export function remoteEligibility(body: string, activePhrases: readonly string[]): RemoteEligibility;
/** Whether text uses a remote-work word of that language (used by the style check, FR-26). */
export function mentionsRemoteWork(text: string, language: Language): boolean;
```

- [ ] **Step 1: Write the failing tests**

```ts
const SEEDS = ["not a remote position", "not a fully remote", "no remote option", "occasional onsite", "occasional on-site",
  "occasional office", "initially remote", "90% remote", "80% remote", "70% remote", "60% remote", "50% remote",
  "day remote", "days remote", "rest remote"];
const eligibility = (body: string) => remoteEligibility(body, SEEDS);

for (const body of ["Work Mode: 100% Remote", "Location: remote / hybrid", "Remote or on-site", "VAGAS 100% REMOTAS",
  "Posición remota", "Work from home", "WFH role", "Home-office", "Teletrabajo", "𝐑𝐞𝐦𝐨𝐭𝐞 .NET role",
  "Remote role. Experience with hybrid search.", "C# developer, remote", "190% remote-first growth"]) {
  test(`remote: ${body}`, () => assert.deepEqual(eligibility(body), { remote: true }));
}

for (const body of ["Work Mode: 100% Onsite", "Hybrid – 3 days onsite", "Location: Noida", "Great team. #RemoteJobs #WFH",
  "Interview: Remote", "Remote interview, then join our office", "Entrevista remota"]) {
  test(`no remote mention: ${body}`, () => assert.deepEqual(eligibility(body), { remote: false, reason: "no remote mention" }));
}

const BLOCKED: [string, string][] = [
  ["This is not a remote position", "not a remote position"],
  ["Not a fully remote position", "not a fully remote"],
  ["No remote option", "no remote option"],
  ["Remote, occasional onsite meetings", "occasional onsite"],
  ["Remote with occasional On‑site visits", "occasional on-site"],
  ["Remote, occasional office days", "occasional office"],
  ["Initially remote, then onsite", "initially remote"],
  ...["90", "80", "70", "60", "50"].map((n): [string, string] => [`${n}% Remote`, `${n}% remote`]),
  ["4 days onsite, 1 day remote", "day remote"],
  ["3 days in office, 2 days remote", "days remote"],
  ["8 days onsite per month, rest remote", "rest remote"],
];
for (const [body, phrase] of BLOCKED) {
  test(`blocked: ${body}`, () => assert.deepEqual(eligibility(body), { remote: false, reason: `blocked by "${phrase}"` }));
}

test("phrases match literally and as whole words", () => {
  assert.equal(postContainsPhrase("Remote (US only) c++", "(us only) c++"), true);
  assert.equal(postContainsPhrase("Remote onsiteless", "onsite"), false);
});
test("a phrase does not match across a line break or inside a hashtag", () => {
  assert.equal(postContainsPhrase("Contract: 3 days\nRemote", "days remote"), false);
  assert.equal(postContainsPhrase("Great role #OnsiteJobs", "onsitejobs"), false);
});
test("remote-work words by language", () => {
  assert.equal(mentionsRemoteWork("I work 100% remotely", "en"), true);
  assert.equal(mentionsRemoteWork("Trabalho em home office", "pt"), true);
  assert.equal(mentionsRemoteWork("Hago teletrabajo", "es"), true);
  assert.equal(mentionsRemoteWork("I work from Curitiba", "en"), false);
});
```

- [ ] **Step 2:** `pnpm exec tsx --test src/domain/remoteWork.test.ts` → FAIL, module not found.
- [ ] **Step 3: Implement.** `remoteRules.ts` holds `REMOTE_WORDS: Record<Language, readonly string[]>` and `REMOTE_INTERVIEW: RegExp[]`:
  - en: `remote`, `remotely`, `work from home`, `wfh`, `home office`, `home-office`
  - pt: `remoto`, `remota`, `remotos`, `remotas`, `remotamente`, `home office`, `home-office`, `teletrabalho`
  - es: `remoto`, `remota`, `remotos`, `remotas`, `remotamente`, `teletrabajo`
  - interview: `remote interview(s)`, `interview(| mode| type| process): remote`, `entrevista remota`

  `remoteEligibility` normalizes, removes hashtags (a `#` not preceded by a letter or digit, plus the letters, digits and `_` after it) and interview mentions, then looks for any language's word (`no remote mention`), then the first active phrase in list order (`blocked by "<phrase>"`). Word boundaries are "no letter or digit on either side", Unicode-aware.
- [ ] **Step 4:** Run the tests → PASS. `pnpm typecheck` → clean.
- [ ] **Step 5:** Commit `Add the remote-work rule (spec 017)`.

### Task 2: Judging a learned phrase

**Files:** Create `src/domain/learnedPhrase.ts`, `src/domain/learnedPhrase.test.ts`. Modify `src/domain/remoteRules.ts`.

**Interfaces — Consumes:** `normalizePhrase`, `postContainsPhrase`; `extractEmails`.
**Produces:**
```ts
export interface JudgedPhrase { phrase: string; active: boolean; note: string | null }
/** `acceptedBodies`: texts of the posts the AI has judged remote. */
export function judgeLearnedPhrase(raw: string, postBody: string, acceptedBodies: readonly string[]): JudgedPhrase;
```
The phrase is normalized and stripped of surrounding quotes and trailing `. , ; : !`. The first failing check gives the note:

| Order | Check (FR-14) | Note when it fails |
| ----- | ------------- | ------------------ |
| 1 | not empty | `no phrase given` |
| 2 | no e-mail address | `holds an e-mail address` |
| 3 | 2 to 8 words (tokens with a letter or digit), at most 60 characters | `needs 2 to 8 words and at most 60 characters` |
| 4 | in the post, outside hashtags | `not in the post` |
| 5 | not a whole-word part of `100% remote`, `fully remote`, `work from home`, `location: remote`, `remote or hybrid` (`PROTECTED_PHRASES`) | `part of a remote statement` |
| 6 | in no accepted body | `found in a post judged remote` |

- [ ] **Step 1: Write the failing tests**

```ts
const post = "Work Mode: 100% Onsite from day 1 in Austin. Remote teams. Mail hr@acme.io. #OnsiteJobs Hiring";
const judge = (raw: string, accepted: string[] = []) => judgeLearnedPhrase(raw, post, accepted);

test("a phrase from the post becomes active, normalized", () =>
  assert.deepEqual(judge('"100% Onsite from day 1."'), { phrase: "100% onsite from day 1", active: true, note: null }));

for (const [raw, note] of [
  ["", "no phrase given"],
  ["mail hr@acme.io", "holds an e-mail address"],
  ["onsite", "needs 2 to 8 words and at most 60 characters"],
  ["work mode: 100% onsite from day 1 in austin", "needs 2 to 8 words and at most 60 characters"],
  ["five days onsite", "not in the post"],
  ["#OnsiteJobs Hiring", "not in the post"],
] as const) {
  test(`left off: ${note} (${raw})`, () => {
    const judged = judge(raw);
    assert.deepEqual([judged.active, judged.note], [false, note]);
  });
}

test("a remote statement is never blocking", () => {
  const judged = judgeLearnedPhrase("from home", "You work from home", []);
  assert.deepEqual([judged.active, judged.note], [false, "part of a remote statement"]);
});
test("a phrase a remote post uses is left off", () => {
  const judged = judge("remote teams", ["Fully remote, you join remote teams."]);
  assert.deepEqual([judged.active, judged.note], [false, "found in a post judged remote"]);
});
```
Add one case: a phrase of two words and more than 60 characters (`"a".repeat(40) + " " + "b".repeat(40)`) gives the length note.

- [ ] **Step 2:** `pnpm exec tsx --test src/domain/learnedPhrase.test.ts` → FAIL.
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** Run → PASS; `pnpm typecheck` clean.
- [ ] **Step 5:** Commit `Judge the blocking phrases the AI suggests (spec 017)`.

### Task 3: Storing constraints and verdicts

**Files:** Create the migration, `src/application/ConstraintRepository.ts`, `src/infrastructure/persistence/PrismaConstraintRepository.ts` and its test. Modify `prisma/schema.prisma`, `src/application/PostRepository.ts`, `PrismaPostRepository.ts` and its test, `database.test.ts`, and the `PostRepository` fakes `pnpm typecheck` names.

**Interfaces — Produces:**
```ts
// application/ConstraintRepository.ts
export type ConstraintSource = "seed" | "ai" | "user";
export interface NewConstraint { phrase: string; source: ConstraintSource; active: boolean; postId: number | null; note: string | null }
export interface Constraint extends NewConstraint { id: number; createdAt: Date }
export interface ConstraintRepository {
  findAll(): Promise<Constraint[]>;                 // by id
  findActivePhrases(): Promise<string[]>;           // by id
  add(constraint: NewConstraint, at: Date): Promise<"added" | "exists">; // a non-empty phrase is unique; empty ones always add
  setActive(id: number, active: boolean): Promise<boolean>;              // false when there is no such id
}
// application/PostRepository.ts
export interface StoredPost { id: number; post: Post; aiRemote: boolean | null }  // null: not judged
setAiRemote(postId: number, verdict: boolean | null): Promise<void>;
```

- [ ] **Step 1: Write the failing tests**

```ts
// PrismaConstraintRepository.test.ts, using tempDatabase()
test("a new database holds the seed phrases, all active", async () => {
  const all = await repo.findAll();
  assert.deepEqual(all.map((c) => c.phrase), SEEDS);   // the 15 phrases of FR-6, in Task 1's order
  assert.ok(all.every((c) => c.source === "seed" && c.active && c.postId === null));
});
test("adds once, turns off and on", async () => {
  const row = { phrase: "5 days onsite", source: "ai", active: true, postId: 7, note: null } as const;
  assert.equal(await repo.add(row, at), "added");
  assert.equal(await repo.add({ ...row, active: false }, at), "exists");
  const added = (await repo.findAll()).at(-1)!;
  assert.deepEqual(added, { ...row, id: added.id, createdAt: at });
  assert.equal(await repo.setActive(added.id, false), true);
  assert.ok(!(await repo.findActivePhrases()).includes("5 days onsite"));
  assert.equal(await repo.setActive(999, true), false);
});
test("rows without a phrase are all kept", async () => {
  const empty = { phrase: "", source: "ai", active: false, postId: 1, note: "no phrase given" } as const;
  assert.deepEqual([await repo.add(empty, at), await repo.add({ ...empty, postId: 2 }, at)], ["added", "added"]);
});
// PrismaPostRepository.test.ts
test("a post starts unjudged and keeps the AI verdict", async () => {
  // save one post; aiRemote is null; setAiRemote(1, false) then findById(1) gives false; setAiRemote(1, null) gives null
});
```
In `database.test.ts`: add `"constraints"` to the expected tables, and in the pre-Prisma test assert `(await new PrismaPostRepository(prisma).findAllWithIds())[0]?.aiRemote === null` and `(await new PrismaConstraintRepository(prisma).findActivePhrases()).length === 15`.

- [ ] **Step 2:** `pnpm test` → the new tests FAIL.
- [ ] **Step 3: Implement.** Migration:

```sql
ALTER TABLE "posts" ADD COLUMN "ai_remote" INTEGER;
ALTER TABLE "outbox" ADD COLUMN "fingerprint" TEXT;
CREATE TABLE "constraints" (
  "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, "phrase" TEXT NOT NULL, "source" TEXT NOT NULL,
  "active" INTEGER NOT NULL DEFAULT 1, "post_id" INTEGER, "note" TEXT, "created_at" TEXT NOT NULL
);
CREATE UNIQUE INDEX "constraints_phrase" ON "constraints" ("phrase") WHERE "phrase" <> '';
INSERT INTO "constraints" ("phrase", "source", "created_at") VALUES
  ('not a remote position', 'seed', '2026-11-27T00:00:00.000Z'), ... one row per FR-6 phrase, same order;
```
Add model `Constraint` (`@@map("constraints")`), `Post.aiRemote Int? @map("ai_remote")` and `Outbox.fingerprint String?`. List the partial index in the schema's "Not modelled here" comment. Run `pnpm exec prisma generate`. `add` checks and inserts in one transaction with `lockForWrite`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass.
- [ ] **Step 5:** Commit `Store blocking phrases and AI verdicts (spec 017)`.

### Task 4: Rewriting and cancelling drafts

**Files:** Modify `src/application/ContactRepository.ts`, `PrismaContactRepository.ts` and its test, and the `ContactRepository` fakes `pnpm typecheck` names.

**Interfaces — Produces:**
```ts
export interface DraftMeta { language: Language; warnings: string[]; fingerprint?: string }
/** New text for a row still in `draft`; address and status stay. Throws `Outbox row <id> is not a draft.` */
rewriteDraft(id: number, content: Pick<DraftContent, "subject" | "body">, meta: DraftMeta): Promise<void>;
/** One transaction: the draft is cancelled, the contact drafted → new, and an event "cancelled draft #<id>: <reason>". */
cancelDraft(id: number, reason: string, at: Date): Promise<void>;
```
`findDrafts` returns `fingerprint` only when the row has one. `drafted → new` is a system move in the repository: `domain/Contact.ts` is not changed, so `--mark` still refuses it.

- [ ] **Step 1: Write the failing tests** in `PrismaContactRepository.test.ts`, following the existing draft tests:
  - `createDraft` with `fingerprint: "f1"` → `findDrafts()[0].fingerprint === "f1"`; without it the key is absent.
  - `rewriteDraft(1, { subject: "New", body: "New body" }, { language: "es", warnings: ["w"], fingerprint: "f2" })` → same id, new values, `to` unchanged, row status `draft`, contact `drafted`, no new event.
  - `cancelDraft(1, "not remote", at)` → row `cancelled`, contact `new`, last event `drafted → new` with note `cancelled draft #1: not remote`; `findOutreachHistory()` shows `hasOutbox: false`; a new `createDraft` for that contact works and `findDrafts()` returns only the new row.
  - both reject with `Outbox row 1 is not a draft.` after `approveDraft`, leaving the row `pending`.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement with the existing `draftContact`, `moveContact` and `addEvent` helpers.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass.
- [ ] **Step 5:** Commit `Rewrite or cancel an unsent draft (spec 017)`.

### Task 5: Capture keeps only remote offers

**Files:** Modify `src/application/CapturePosts.ts`, its test, `src/main.ts` (`capture`).

**Interfaces — Consumes:** `remoteEligibility`, `ConstraintRepository.findActivePhrases`.
**Produces:** `new CapturePosts(searchPage, posts, constraints, logger)`; `CaptureSummary` gains `notRemote: number`.

- [ ] **Step 1: Write the failing test** and add `notRemote: 0` to the existing expected summaries:

```ts
test("discards offers that are not remote and says why", async () => {
  const onsite = Post.create({ source: "linkedin", externalId: "o", body: "Hiring: .NET developer. Location: Onsite." });
  const partly = Post.create({ source: "linkedin", externalId: "p", body: "Hiring: .NET developer. Location: 90% Remote." });
  // constraints fake: findActivePhrases returns ["90% remote"]
  const summary = await new CapturePosts(fakeSearchPage([post("a"), onsite, partly, article("x")]).page, repo, constraints, logger).execute("react");
  assert.deepEqual(repo.saved.map((p) => p.externalId), ["a"]);
  assert.deepEqual(summary, { found: 4, notJobOffers: 1, notRemote: 2, saved: 1, duplicates: 0 });
  assert.deepEqual(entries.filter((e) => e.message === "Post discarded: not remote").map((e) => e.fields?.reason),
    ["no remote mention", 'blocked by "90% remote"']);
});
```
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Load the phrases once, after `collectPosts`. Job-offer check first, then remote. The log fields are `describe(post)` plus `reason`. `duplicates = found - notJobOffers - notRemote - saved`. Wire `PrismaConstraintRepository` in `main.ts`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass.
- [ ] **Step 5:** Commit `Capture only remote job offers (spec 017)`.

### Task 6: Managing constraints

**Files:** Create `src/application/ManageConstraints.ts`, `src/domain/formatConstraints.ts` and their tests. Modify `src/cliArgs.ts`, `cliArgs.test.ts`, `src/main.ts`.

**Interfaces — Produces:**
```ts
export class ManageConstraints {
  constructor(constraints: ConstraintRepository, posts: PostRepository, now?: () => Date);
  list(): Promise<Constraint[]>;
  add(phrase: string): Promise<string>;                                  // the stored (normalized) phrase
  set(id: number, active: boolean): Promise<{ phrase: string; cleared: number }>;
}
// domain declares its own row type
export function formatConstraints(rows: { id: number; active: boolean; source: string; phrase: string; postId: number | null; note: string | null; createdAt: Date }[]): string;
// cliArgs.ts
export const CONSTRAINT_ADD_USAGE = 'Usage: pnpm start --constraint-add "<phrase>"';
export const CONSTRAINT_SET_USAGE = "Usage: pnpm start --constraint-set <id> on|off";
```

- [ ] **Step 1: Write the failing tests** (fake repositories):
  - `add(" 5 Days  Onsite ")` stores `{ phrase: "5 days onsite", source: "user", active: true, postId: null, note: null }`.
  - `add("  ")` rejects `The phrase must not be empty.`; adding it twice rejects `"5 days onsite" is already in the table.`
  - `set(999, false)` rejects `No constraint with id 999.`; turning on a row with `phrase: ""` rejects `Constraint 3 has no phrase and cannot be turned on.`
  - `set(id, false)` on an `ai` row with `postId: 1`, phrase `"client site"`, where posts 1 and 2 have `aiRemote: false` (2 contains the phrase), post 3 `false` without it and post 4 `true` with it → `setAiRemote(1, null)` and `(2, null)` only, `cleared: 2`. The same on a row already off. Turning on clears nothing.
  - `formatConstraints([])` is `No constraints.`; one row gives a line holding `#1`, `on` or `off`, the source, `post #7` or `-`, the date `2026-11-27`, the phrase and the note.
  - `pickCommand(["--constraint-set", "3", "off"]) === "--constraint-set"`; the existing help test covers the three new flags.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3: Implement.** Flags `--constraints`, `--constraint-add`, `--constraint-set`, with a `Constraints` block in `HELP_TEXT`. `main.ts` prints the table, `Added "<phrase>".`, or `Constraint <id> ("<phrase>") is <on|off>. <n> post(s) will be judged again.` (second sentence only when off). A value other than `on`/`off`, or a missing argument, throws the usage line.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass. `DB_PATH` set to a temporary file: `--constraints` lists 15 rows; add, turn off, list again.
- [ ] **Step 5:** Commit `Add the --constraints commands (spec 017)`.

### Task 7: The new AI contract

**Files:** Modify `buildEmailPrompt.ts`, `checkEmailStyle.ts`, `EmailWriter.ts`, `AnthropicEmailWriter.ts`, their tests, and in `PrepareDrafts.ts` and its test only what typecheck and the style rule require.

**Interfaces — Produces:**
```ts
export interface WrittenEmail { fullyRemote: boolean; blockingPhrase: string; needs: string[]; matches: string[];
  subject: string; body: string; inputTokens: number; outputTokens: number }
export interface StyleContext { language: Language; mayMentionLocation: boolean; city: string; country: string }
// new problem string:
"Say that you have been working 100% remotely with a client."
```

- [ ] **Step 1: Write the failing tests**

```ts
// buildEmailPrompt.test.ts: add to the "states the rules" list
"fullyRemote", "blockingPhrase", '"needs"', '"matches"', "remote or hybrid", "100% remotely",
"leave needs, matches, subject and body empty", "any employer in the resume"
test("the system prompt has no sample sentence to copy", () => {
  const { system } = buildEmailPrompt(input);
  for (const part of ["Ascensus", "Example of the pattern", "directly relevant"]) assert.ok(!system.includes(part), part);
});
// checkEmailStyle.test.ts: ctx gains language: "en"; ok.body becomes `${words(79)} remotely`
test("a body without a remote-work word is flagged, by language", () => {
  assert.deepEqual(checkEmailStyle({ ...ok, body: words(80) }, ctx), ["Say that you have been working 100% remotely with a client."]);
  assert.deepEqual(checkEmailStyle({ ...ok, body: `${words(80)} teletrabajo` }, { ...ctx, language: "es" }), []);
});
// AnthropicEmailWriter.test.ts
const reply = { fullyRemote: true, blockingPhrase: "", needs: ["n"], matches: ["m"], subject: "S", body: "B" };
// request: effort "medium", max_tokens 8000, schema.required deepEqual Object.keys(reply) in that order
// write() returns { ...reply, inputTokens: 1200, outputTokens: 300 }
// unexpected format also for: a missing fullyRemote, "fullyRemote":"yes", needs: "n"
```
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3: Implement.** In `SYSTEM`, delete the bullets that start "Open with one concrete piece of work" and "Example of the pattern". Replace the "Read the post" bullet with the first four below, keep the others, add the last two, and replace the reply-shape line:

```
- Step 1, work mode. Decide whether the post offers the role fully remotely, and put the answer in fullyRemote. A "remote or hybrid" role counts. On-site, hybrid-only and partly remote roles, roles that require presence somewhere, and "remote" used about something else (such as remote teams in an office job) do not count.
- If fullyRemote is false, put in blockingPhrase the shortest words copied exactly from the post, 2 to 8 words, that show it, leave needs, matches, subject and body empty, and stop. If it is true, leave blockingPhrase empty.
- Step 2, read the post (the job description) closely. Put its two or three key needs in needs: the stack, the domain, the main problem or responsibility, and any named product, project or constraint. Use the post's own terms for them, so the e-mail could not be sent unchanged to a different post.
- Step 3, put in matches the work in the resume that answers each need. Step 4, write the e-mail from those needs and matches.
- Open with the resume work that best answers the post's most important need. It may come from any employer in the resume, not the most recent one by default. Word the opening, the link to the post and the closing question for this post.
- Include one sentence, worded afresh for this post, saying the sender has been working 100% remotely and successfully with a client, based on the remote contract in the resume. State no duration the resume does not show.

Reply with JSON only, in this shape: {"fullyRemote": true, "blockingPhrase": "", "needs": ["..."], "matches": ["..."], "subject": "...", "body": "..."}. Use \\n for line breaks inside the body.
```
The adapter: schema with all six required, `effort: "medium"`, `MAX_TOKENS = 8000`, and `parseEmail` checks each type. `PrepareDrafts` passes `language` in the style context; its test's `good` reply gets the four new fields (`true`, `""`, `[]`, `[]`) and `remotely` in the body.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass.
- [ ] **Step 5:** Commit `Have the AI judge the work mode and read the post before writing (spec 017)`.

### Task 8: The new --prepare flow

**Files:** Create `src/domain/draftFingerprint.ts` and its test. Modify `PrepareDrafts.ts`, its test, `src/main.ts`.

**Interfaces — Consumes:** everything above.
**Produces:**
```ts
/** SHA-256 hex of the system prompt, user message, resume and signature (FR-17a). */
export function draftFingerprint(prompt: EmailPrompt, signature: string): string;
new PrepareDrafts(contacts, posts, constraints, profiles, writer, logger, now?, resumePdf?, sameCompanyDays?)
export interface PrepareDraftsSummary { drafted; rewritten; cancelled; unchanged; withWarnings; withoutPost;
  skippedRepeat; blockedByRule; notRemote; phrasesAdded; inputTokens; outputTokens }  // all number
```
The flow:
```
load profile, posts, active phrases, history
fresh  = findAll("new")            // taken before any cancellation, so a cancelled contact waits for the next run
drafts = findDrafts()
for each draft:  attempt(findById(draft.contactId), draft)
for each fresh:  repeatSkip first (spec 015, unchanged), then attempt(contact)

attempt(contact, draft?):
  for each post of the contact, in order:
    reason = "not a job offer" | remoteEligibility reason | "judged not remote earlier"  (first that applies)
    if reason: blockedByRule++, log "Post not sent to the AI" {contactId, postId, reason}; next post
    prompt, fingerprint
    if draft?.fingerprint == fingerprint: unchanged++; done
    reply = write(prompt)
    if !reply.fullyRemote:
      notRemote++; setAiRemote(post, false); judged = judgeLearnedPhrase(reply.blockingPhrase, body, accepted bodies)
      add {…judged, source "ai", postId}; if added and active: phrasesAdded++, reload the active phrases
      next post
    style check and one retry (only subject and body of the second reply are used)
    createDraft or rewriteDraft (body + signature, language, warnings, fingerprint); setAiRemote(post, true); done
  none left:
    with draft: cancelDraft(draft.id, "no qualifying post"); cancelled++; history entry → status "new", hasOutbox false
    else: withoutPost++, warn "Contact without a qualifying post, no draft"
```
`drafted` counts new drafts, `rewritten` rewrites, `withWarnings` both. Tokens include rejected and retried calls. An error keeps today's message (`Contact #<id>: … --mark <id> skipped …`) for drafts and new contacts alike, after the `Drafting stopped` log. Log `Draft written` or `Draft rewritten`, `Draft cancelled`, `Phrase added` {phrase, active, note}, and `needs`/`matches` at debug.

- [ ] **Step 1: Write the failing tests.** Extend the fakes: `fakeContacts` serves `findById` and `findDrafts` from a drafts option and records `rewriteDraft`/`cancelDraft`; `fakePosts` records `setAiRemote` and updates `aiRemote`; add `fakeConstraints(phrases)`. `run` gains `drafts?` and `phrases?`. Update the existing summaries and the "without a qualifying post" message. Add:

```ts
const onsite: WrittenEmail = { ...good, fullyRemote: false, blockingPhrase: "5 days at the client", needs: [], matches: [], subject: "", body: "" };
```
| Test name | Setup | Assertions |
| --------- | ----- | ---------- |
| a blocked post costs no call, new contact or draft | three posts: a phrase hit, `aiRemote: false`, no remote word; one new contact and one drafted contact; writer queue empty | `writer.prompts.length === 0`, `blockedByRule` equals the posts checked, the draft is cancelled, `cancelled === 1`, `withoutPost` counts only the new contact |
| a not-remote verdict writes no draft and teaches a phrase | post holds "5 days at the client"; reply `onsite` | no draft, `setAiRemote(1, false)`, constraint `{ phrase: "5 days at the client", source: "ai", active: true, postId: 1, note: null }`, `notRemote 1`, `phrasesAdded 1`, `withoutPost 1`; a second `execute()` makes no call |
| a learned phrase stops a later post in the same run | contacts 1 and 2 whose posts both hold it; one reply | one prompt, `blockedByRule 1` |
| the next qualifying post is tried | contact with posts 1 and 2; replies `onsite`, `good` | one draft, second prompt holds "Post 2." |
| a phrase that fails a check is added off | reply with `blockingPhrase: "onsite"` | row `active: false`, `phrasesAdded 0` |
| an accepted post is recorded | reply `good` | `setAiRemote(1, true)`, draft meta has a 64-character `fingerprint` |
| unchanged drafts make no call | run once on a new contact, feed the stored draft back, run again with an empty queue | `unchanged 1`, no new prompt |
| a changed input rewrites once | the same, each with one of: another post body, profile skills, signature, resume; and a draft with no fingerprint | one call, `rewritten 1`, `createDraft` not called, rewrite has body + signature |
| a rewrite skips the repeat checks | drafted contact whose colleague was e-mailed yesterday | rewritten |
| a cancelled draft frees its company | drafted `a@acme.io` with an on-site post, new `b@acme.io` | cancelled, and `b` drafted in the same run; `a` not drafted again |
| a draft whose posts are gone is cancelled | drafted contact, `posts: []` | `cancelDraft` called, no call |
| an error midway leaves later drafts as they were | two drafts, replies `good`, `Error("boom")` | first rewritten, second untouched, message names contact #2 |
| a retry's verdict is ignored | replies `{ ...good, body: dashed.body }`, `{ ...good, fullyRemote: false }` | draft written |

`draftFingerprint.test.ts`: equal inputs give equal 64-hex strings; changing `system`, `user`, `resumePdf` or the signature changes it.
- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement the flow; wire `PrismaConstraintRepository` into `--prepare` in `main.ts`; update the `--prepare` line in `HELP_TEXT` to `sync contacts, draft new e-mails and refresh unsent drafts`.
- [ ] **Step 4:** `pnpm test && pnpm typecheck` → pass.
- [ ] **Step 5:** Commit `Draft, rewrite and cancel from remote posts only (spec 017)`.

### Task 9: Docs and the real run

**Files:** `README.md`, `specs/README.md`, `spec.md`, `tasks.md`.

- [ ] **Step 1:** README (FR-28): in "Job offers" the remote rule; a new "Constraints" section with the three commands and the guards; in "Drafts and review" re-drafting, cancelling, the fingerprint and the new summary counts; the three commands in "Quick start"; "Logging" names `Post discarded: not remote`.
- [ ] **Step 2:** Copy `data/posts.db` to a new empty temporary folder. With `DB_PATH` pointing at the copy, run `pnpm start --constraints` (15 rows) to confirm the migration.
- [ ] **Step 3:** Ask the user to approve the AI spend (about 6 posts plus retries). Only after approval: `pnpm start --prepare` on the copy.
- [ ] **Step 4:** Read every draft and the constraints table. Pass: each draft mentions remote work, no two open with the same sentence, each names a detail of its own post, no fact is missing from the resume, no learned phrase looks too broad. A second `--prepare` makes no AI call. Report the results, with token totals, and let the user read the drafts.
- [ ] **Step 5:** `pnpm test && pnpm typecheck`; tick the acceptance criteria; set spec and index to Implemented. Commit `Document remote-only offers and mark spec 017 implemented`.
