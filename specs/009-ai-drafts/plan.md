# 009 – AI-Written Drafts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** For each new contact, have an AI model (Claude Haiku 5.5, behind a provider-neutral port) write a first e-mail in the post's language from the user's profile. Check every draft against the style rules, and let the user approve, edit, skip or block it before it becomes a `pending` outbox row.

**Architecture:**
- **Domain:** pure code for language detection, time-zone signals, profile parsing, prompt building, the style check and the editable message format.
- **Application:** `PrepareDrafts` and `ReviewDrafts`, behind three new ports: `EmailWriter`, `ProfileSource` and `DraftReviewer`.
- **Storage:** outbox rows in `SqliteContactRepository`, written in the same transaction as the contact's status.
- **Infrastructure:** `.env` loading, the Anthropic adapter (the only provider-specific code) and a terminal reviewer.

**Tech Stack:** TypeScript ESM, `node:sqlite`, `node:test`, `node:readline/promises`, `node:child_process`, `process.loadEnvFile`. One new dependency: `@anthropic-ai/sdk`.

**Spec:** [spec.md](spec.md). Overall design: [../008-email-outreach/design.md](../008-email-outreach/design.md).

## Global Constraints
- **Constitution:**
  - `domain` imports nothing outside `domain`, and `application` imports only `domain`.
  - `infrastructure` folders don't import each other; `config/`, `llm/`, `profile/` and `terminal/` are separate folders.
  - `main.ts` is the only composition root.
  - The Anthropic SDK is imported **only** in `src/infrastructure/llm/`.
- **Done means** `npm run typecheck` and `npm test` both pass.
- **Languages** are exactly `en`, `pt` and `es`. A post whose language is unclear defaults to `en`. The current 91 posts must all detect as `en`.
- **Style limits:**
  - The body is 60–150 words, counted **before** the signature is added.
  - The subject is at most 60 characters.
  - One retry with the problems listed. After a second failure the draft is kept with warnings.
- **Model settings:** `LLM_MODEL` defaults to `claude-haiku-5-5` in `.env.example`, with effort `low`.
- **Secrets:**
  - No key or password value ever appears in a log line or an error message.
  - `.env` is git-ignored.
  - The recruiter's e-mail address is never part of a prompt.
- **Timestamps** are ISO 8601. **Commits** have a one-line message and **no** `Co-Authored-By` line.
- **Tests** use invented text and addresses only.
- **Paid runs:** anything that calls the real API runs only after the user approves the spend, and only on a copy of the database (`DB_PATH`).

## Review Focus
1. **A terse keyword-only post, or a styled-Unicode Portuguese post.** The first detects as `en`, the second as `pt`. Covered in Task 1.
2. **The model breaks the rules twice** (an emoji, a dash, "rate", or the city with no time-zone signal). The draft is saved with readable warnings, shown in review, and never silently dropped. Covered in Tasks 3 and 8.
3. **A missing or blank `.env` value, or an unknown `LLM_PROVIDER`.** The error names the setting and never contains a secret's value. Capture and the contact commands still work without `.env`. Covered in Tasks 6, 7 and 10.
4. **A model reply that isn't valid JSON, is a refusal, or is cut off.** There's a clear error, the run stops, and the contacts already drafted stay drafted. Running again continues with the rest. Covered in Tasks 7 and 8.
5. **An edited `To:` address that belongs to another contact.** Approval fails with the reason, the draft stays, and the user is asked again. Covered in Tasks 5 and 9.

---

### Task 1: Detect a post's language and store it

**Files:**
- Create: `src/domain/languageWords.ts` (data), `src/domain/detectLanguage.ts`
- Test: `src/domain/detectLanguage.test.ts`
- Modify: `src/domain/Post.ts`. Add a `language` getter.
- Modify: `src/infrastructure/persistence/SqlitePostRepository.ts`. Add the `lang` column, the migration and the insert.
- Test: `src/infrastructure/persistence/SqlitePostRepository.test.ts` (append).

**Interfaces:**
- Produces:
  ```ts
  export const LANGUAGES = ["en", "pt", "es"] as const;
  export type Language = (typeof LANGUAGES)[number];
  /** The language with the most common-word hits; "en" unless the winner has ≥ 3 hits and beats the runner-up. */
  export function detectLanguage(text: string): Language;
  // Post
  get language(): Language; // detectLanguage(this.body)
  ```
- `languageWords.ts` exports `LANGUAGE_WORDS: Record<Language, readonly string[]>`, with about 25 words each. It avoids words shared by Portuguese and Spanish (`de`, `que`, `para`, `con`/`com` count only for their own language).

- [ ] **Step 1: Write the failing tests**
  - **`detectLanguage.test.ts`:**
    - `English`: `"We are hiring a .NET developer with experience in Azure. You will work with our team."` → `"en"`.
    - `Portuguese`: `"Estamos contratando desenvolvedor .NET. Você vai trabalhar com nossa equipe, vaga remota, experiência com Azure."` → `"pt"`.
    - `Spanish`: `"Buscamos desarrollador .NET con experiencia. Usted trabajará con nuestro equipo, puesto remoto."` → `"es"`.
    - `a terse keyword post defaults to English`: `"Backend Engineer - Remote UK .Net, C#, Azure"` → `"en"`.
    - `styled Unicode Portuguese`: `"𝐄𝐬𝐭𝐚𝐦𝐨𝐬 𝐜𝐨𝐧𝐭𝐫𝐚𝐭𝐚𝐧𝐝𝐨 desenvolvedor, você vai trabalhar com nossa equipe"` → `"pt"`.
    - `a tie defaults to English`: a text with exactly the same hit count for `pt` and `es`, and at least 3 each → `"en"`.
  - **`SqlitePostRepository.test.ts`:**
    - `stores the detected language`: saving the Portuguese text above (as a job post body that passes the rule, e.g. prefixed `"Vaga: desenvolvedor .NET. Remoto. "`), then the raw query `SELECT lang FROM posts`, gives `"pt"`.
    - `an old database gets the lang column and is filled once`:
      1. Create a file database with the pre-009 schema, i.e. a `posts` table without `lang`. The simplest way: open a `SqlitePostRepository`, save a post, then run `ALTER TABLE posts DROP COLUMN lang` with a raw connection.
      2. Reopen it with `SqlitePostRepository`.
      3. `SELECT lang FROM posts` gives the detected value.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because the module can't be found or the column is missing.

- [ ] **Step 3: Implement**
  - Score with NFKC-lowercased `\p{L}+` words.
  - Add `lang TEXT NOT NULL DEFAULT 'en'` to `CREATE TABLE posts`, and write `post.language` in `insert`.
  - Split `migrate()` into two independent checks: the existing job-offer step, and a new `lang` step. The `lang` step runs `ALTER TABLE posts ADD COLUMN lang …` only if the column is missing, then updates every row with `detectLanguage(body)` in one transaction.

- [ ] **Step 4: Run the tests and confirm they pass, then check the real data (read-only)**
  - Run: `npm test`. Expected: PASS.
  - Run (a scratch script in the plan workspace, opening `data/posts.db` read-only): count `detectLanguage(body)` per language. Expected: `{ en: 91 }`.

- [ ] **Step 5: Commit**
  `git add src/domain src/infrastructure/persistence && git commit -m "Detect and store each post's language"`

---

### Task 2: Time-zone signals and the profile

**Files:**
- Create: `src/domain/mentionsTimeZone.ts`, `src/domain/Profile.ts`
- Test: `src/domain/mentionsTimeZone.test.ts`, `src/domain/Profile.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function mentionsTimeZone(text: string): boolean;
  export interface Profile { skills: string; experience: string; problems: string; city: string; country: string; timeZone: string; signature: string }
  export function parseProfile(text: string): Profile;
  ```

- [ ] **Step 1: Write the failing tests**
  - **`mentionsTimeZone`:**
    - **true** for each of: `"Must overlap with EST hours"`, `"work in the PST time zone"`, `"timezone: CET"`, `"US hours required"`, `"nearshore team"`, `"LATAM candidates"`, `"fuso horário de Brasília"`, `"zona horaria de México"`.
    - **false** for: `"Remote .NET contract, 6 months"`, `"testing our estimates"` (no whole-word `EST`), `"bestselling"`.
  - **`parseProfile`:** use a fixture with the five headings: `## Skills`, `## Experience`, `## Problems I solve`, `## Location` (with lines `City: Lisbon`, `Country: Portugal`, `Time zone: WET`) and `## Signature` (`"Alex Doe\nalex@example.com"`).
    - `reads every section`: the returned fields equal the trimmed section text; `city === "Lisbon"`, `country === "Portugal"`, `timeZone === "WET"`, and `signature === "Alex Doe\nalex@example.com"`.
    - `headings are case-insensitive`: `## skills` works.
    - `a missing section throws`: without `## Experience` it throws `Profile is missing the "## Experience" section.`; with an empty `## Skills` it throws the same message for Skills.
    - `a missing location line throws`: without `Country:` it throws `The "## Location" section needs a "Country:" line.`

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the modules can't be found.

- [ ] **Step 3: Implement**
  - **Time-zone signals:** whole-word, case-insensitive regexes on NFKC text. Keep the signal list as a `const` array in the same file.
  - **Profile:** split on lines matching `/^##\s+(.+?)\s*$/m`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/domain && git commit -m "Parse the user profile and detect time-zone signals"`

---

### Task 3: Message text format and the style check

**Files:**
- Create: `src/domain/messageText.ts`, `src/domain/emailStyleRules.ts` (data), `src/domain/checkEmailStyle.ts`
- Test: `src/domain/messageText.test.ts`, `src/domain/checkEmailStyle.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface MessageText { to?: string; subject: string; body: string }
  export function parseMessage(text: string): MessageText; // To:/Subject: headers, blank line, body; CRLF ok
  export function formatMessage(message: MessageText): string;
  export interface StyleContext { mayMentionLocation: boolean; city: string; country: string }
  /** Problems in a draft (before the signature is added); empty when it passes. */
  export function checkEmailStyle(draft: { subject: string; body: string }, context: StyleContext): string[];
  ```
- **Exact problem strings.** Each appears at most once, in this order:
  1. `Remove emojis.`
  2. `Use plain punctuation: no em or en dashes, curly quotes or the … character.`
  3. `Remove Markdown formatting.`
  4. `Replace the placeholder <match> with real text.` (the first `[…]` found)
  5. `The body has <n> words; keep it between 60 and 150.`
  6. `The subject has <n> characters; keep it to 60 at most.`
  7. `Do not mention pay or rates.`
  8. `Do not mention visas, sponsorship or work permits.`
  9. `Do not mention the city or country.`
  10. `Avoid the stock phrase "<phrase>".` (one line per phrase found)

- [ ] **Step 1: Write the failing tests**
  - **`messageText.test.ts`:**
    - `parses Subject and body`: `"Subject: S\n\nHello\nthere\n"` → `{ subject: "S", body: "Hello\nthere" }`.
    - `parses To and Subject in any case, with CRLF`: `"to: a@b.io\r\nSUBJECT: S\r\n\r\nB"` → `{ to: "a@b.io", subject: "S", body: "B" }`.
    - Errors:
      - a missing subject throws `A message needs a "Subject:" line at the top.`;
      - an unknown header (`Cc:`) throws `Unknown header "Cc". Use To: and Subject:.`;
      - an empty body throws `The message body is empty.`
    - `format and parse round-trip`: `parseMessage(formatMessage(m))` deep-equals `m` for `{ to: "a@b.io", subject: "S", body: "Line 1\n\nLine 2" }`.
  - **`checkEmailStyle.test.ts`:**
    - Fixtures:
      - `words(n)` builds a body of `n` plain words.
      - `ok = { subject: "Senior .NET role at Acme", body: words(80) }`.
      - `ctx = { mayMentionLocation: false, city: "Lisbon", country: "Portugal" }`.
    - Tests:
      - `a plain draft passes`: `checkEmailStyle(ok, ctx)` → `[]`.
      - One test per problem 1–8, each adding one offending element to `ok`:
        - an emoji `🚀`;
        - an em dash `—`, an en dash `–`, `“quotes”` and `…`;
        - `**bold**`, a line starting `# ` and a line starting `- `;
        - `[Name]`;
        - `words(40)` and `words(170)`;
        - a 61-character subject;
        - `"$80/hr"`, `"€500 per day"`, `"50k USD"`, `"rate"`, `"por hora"`;
        - `"visa"`, `"sponsorship"`, `"work permit"`, `"visto"`.

        Each yields exactly that problem string.
      - `location is flagged only when not allowed`: a body containing `"Lisbon"` gives `Do not mention the city or country.` with `ctx`, and `[]` with `{ ...ctx, mayMentionLocation: true }`.
      - `"accurate" and "separate" are not "rate"`: a body with those words passes.
      - `stock phrases`: a body containing `"I hope this email finds you well"` gives `Avoid the stock phrase "I hope this email finds you well".`
      - `the subject is checked for emojis too`.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the modules can't be found.

- [ ] **Step 3: Implement**
  - **Data:** `emailStyleRules.ts` exports `STOCK_PHRASES` (English, lowercase: e.g. "i hope this email finds you well", "i came across your post", "i am writing to express", "i would love the opportunity", "thrilled", "passionate about", "leverage my", "look no further") and `VISA_WORDS`.
  - **Emojis:** match `\p{Extended_Pictographic}`.
  - **Money:** match `/(?:[$€£]|\b(?:usd|eur|gbp|brl)\b|r\$)\s?\d|\d[\d.,]*\s?(?:k\b|usd|eur|gbp)|\/\s?h(?:r|our)?\b|\bper hour\b|\bpor hora\b|\brates?\b/i`.
  - **Words:** count whitespace-separated tokens.
  - **Location:** case-insensitive whole-word match of `city` or `country`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/domain && git commit -m "Check drafts against the plain-style rules"`

---

### Task 4: Build the prompt

**Files:**
- Create: `src/domain/buildEmailPrompt.ts`
- Test: `src/domain/buildEmailPrompt.test.ts`

**Interfaces:**
- Consumes: `Language` (Task 1), `Profile` (Task 2).
- Produces:
  ```ts
  export interface EmailPrompt { system: string; user: string }
  export interface EmailPromptInput { postBody: string; authorName: string | null; language: Language; profile: Profile; mayMentionLocation: boolean }
  export function buildEmailPrompt(input: EmailPromptInput): EmailPrompt;
  /** Appends "Your previous draft had these problems. Fix all of them:\n- …" to the user message. */
  export function withRetryProblems(prompt: EmailPrompt, problems: readonly string[]): EmailPrompt;
  ```
- **Ruling, carried from the spec's intent:** the language instruction goes in the **user** message, not the system prompt. This keeps `system` identical for every request, as the spec wants for caching.

- [ ] **Step 1: Write the failing tests**
  - Use a `profile` fixture and an `input` with `language: "en"`, `mayMentionLocation: false`, `authorName: "Jane Doe"` and a post body.
  - `the system prompt is the same for every input`: `buildEmailPrompt(a).system === buildEmailPrompt(b).system` for two different inputs.
  - `the system prompt states the rules`: `system` contains `"only facts from the profile"`, `"Never mention rate"`, `"visa"`, `"60 to 150 words"`, `"60 characters"`, `"no emojis"`, `"Do not add a signature"`, and asks for JSON with `subject` and `body`.
  - `the user message carries the post, the author and the profile`: `user` includes the post body, `"Jane Doe"`, `profile.skills`, `profile.experience` and `profile.problems`. It does **not** include `profile.signature`.
  - `language`: for `"pt"`, `user` contains `"Write the subject and body in Portuguese."`; for `"es"`, `"Spanish"`; for `"en"`, `"English"`.
  - `location both ways`:
    - with `mayMentionLocation: true`, `user` contains `` `You may mention that the user is based in ${city}, ${country} (${timeZone})` ``;
    - with `false`, it contains `"Do not mention where the user lives."` and neither the city nor the country.
  - `no author name`: `authorName: null` gives `"Author: unknown"`.
  - `withRetryProblems`: the result's `user` ends with each problem on its own `- ` line, and `system` is unchanged.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement `buildEmailPrompt` and `withRetryProblems`**
  - The **system** prompt is a module-level constant. It says, in short plain sentences:
    - the role: write a short first e-mail from a contractor to the recruiter who posted the job;
    - the style rules, mirroring Task 3;
    - only facts from the profile;
    - never mention rate, pay, visa, sponsorship or work permits;
    - no greeting placeholder;
    - do not add a signature;
    - reply with JSON `{"subject": "...", "body": "..."}`.
  - The **user** message is built from labelled sections (`Post:`, `Author:`, `Profile:`), then the language line, then the location line.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/domain && git commit -m "Build a provider-neutral prompt for each e-mail"`

---

### Task 5: Outbox drafts in SQLite

**Files:**
- Modify: `src/application/ContactRepository.ts` (types and four methods), `src/infrastructure/persistence/SqliteContactRepository.ts`
- Modify: the fake repositories in `src/application/SyncContacts.test.ts` and `MarkContact.test.ts`. Add the new methods as `notUsed`.
- Test: `src/infrastructure/persistence/SqliteContactRepository.test.ts` (append; `setup()` returns `path` too).

**Interfaces:**
- Consumes: `Language` (Task 1), the phase 008 port.
- Produces:
  ```ts
  export interface DraftContent { to: string; subject: string; body: string }
  export interface DraftMeta { language: Language; warnings: string[] }
  export interface Draft extends DraftContent, DraftMeta { id: number; contactId: number; contactName: string | null; posts: ContactPostRef[] }
  export type DismissStatus = "skipped" | "do_not_contact";
  // on ContactRepository:
  /** One transaction: outbox row (kind initial, status draft, lang, warnings, not_before = at); contact new → drafted; event "draft #<id>". */
  createDraft(contactId: number, content: DraftContent, meta: DraftMeta, at: Date): Promise<number>;
  findDrafts(): Promise<Draft[]>; // oldest first
  /** One transaction: draft → pending with this content, not_before = at; contact drafted → queued; event "approved draft #<id>" (+ ", address changed from <old> to <new>"). */
  approveDraft(id: number, content: DraftContent, at: Date): Promise<void>;
  /** One transaction: draft → cancelled; contact drafted → status; event "dismissed draft #<id>". */
  dismissDraft(id: number, status: DismissStatus, at: Date): Promise<void>;
  ```
- **Outbox table:**
  - It follows the design schema, plus `lang TEXT NOT NULL` and `warnings TEXT NOT NULL DEFAULT ''` (problems joined with `\n`).
  - `message_id` is `TEXT UNIQUE`, nullable.
- **Errors**, each writing nothing:
  - `Contact <id> is not new.`
  - `Outbox row <id> is not a draft.`
  - `Address <to> already belongs to contact #<n>.`

- [ ] **Step 1: Write the failing tests**
  - Use `draft = { to: "jobs@acme.io", subject: "Hello", body: "Hi Jane" }` and `meta = { language: "pt", warnings: ["Remove emojis."] }`, after `link(jane(), 1, at)`.
  - `createDraft stores a draft and moves the contact to drafted`: it returns `1`. `findDrafts()` deep-equals `[{ id: 1, contactId: 1, contactName: "Jane", posts: [{ id: 1, url: "https://example.com/post/1" }], ...draft, ...meta }]`, the status is `drafted`, and the last event note is `"draft #1"`.
  - `createDraft refuses a contact that is not new`: it rejects with `Contact 1 is not new.`, and there is still only one draft.
  - `approveDraft queues the approved text`: approving with subject `"Edited"` at `at2` leaves `findDrafts()` as `[]` and the status `queued`. The raw row has `status 'pending'`, `subject 'Edited'`, `not_before = at2.toISOString()` and `kind 'initial'`.
  - `approveDraft with a new address changes the contact's address`: approving with `to: "hr@acme.io"` makes it the contact's e-mail, and the note ends `address changed from jobs@acme.io to hr@acme.io`.
  - `approveDraft with another contact's address fails and changes nothing`: link `hr@other.io` to post 2, then approve with that address. It rejects with `Address hr@other.io already belongs to contact #2.`. The draft remains, the status is still `drafted`, and the history length is unchanged.
  - `dismissDraft cancels and sets the status`: `dismissDraft(1, "do_not_contact", at2)` leaves no drafts and the status `do_not_contact`.
  - `approving a dismissed draft fails`: it rejects with `Outbox row 1 is not a draft.`

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because `createDraft is not a function`.

- [ ] **Step 3: Implement**
  - `CREATE TABLE IF NOT EXISTS outbox (...)` goes in the constructor.
  - Every method uses the existing `transaction()` helper, guards status changes with `WHERE status = ?`, and checks `changes`.
  - Extract the posts query from `toStored` into a private `postsOf(contactId)`.
  - Split `warnings` on `\n`; an empty string gives `[]`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit**
  `git add src/application src/infrastructure/persistence && git commit -m "Store e-mail drafts in an outbox table"`

---

### Task 6: Settings from .env

**Files:**
- Create: `src/infrastructure/config/env.ts`
- Test: `src/infrastructure/config/env.test.ts`
- Create: `.env.example`
- Modify: `.gitignore` (add `.env`) and `specs/constitution.md` (rules 5 and 6).

**Interfaces:**
- Produces:
  ```ts
  /** Loads the file into process.env when it exists; does nothing when it doesn't. */
  export function loadEnv(path?: string /* ".env" */): void;
  export interface LlmConfig { provider: string; model: string; apiKey: string }
  /** Throws `Missing <NAME> in .env. See "Settings (.env)" in the README.` for the first missing or blank value. */
  export function readLlmConfig(env?: Record<string, string | undefined> /* process.env */): LlmConfig;
  ```

- [ ] **Step 1: Write the failing tests**
  - `reads the three values, trimmed`: `{ LLM_PROVIDER: " anthropic ", LLM_MODEL: "claude-haiku-5-5", LLM_API_KEY: "k" }` → `{ provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }`.
  - `names the first missing value`: without `LLM_MODEL` it throws `Missing LLM_MODEL in .env. See "Settings (.env)" in the README.`; a blank `LLM_API_KEY` (`"  "`) throws the same message for that name.
  - `never echoes a secret`: with `LLM_API_KEY: "sk-secret-123"` and no `LLM_MODEL`, the thrown message does not contain `"sk-secret-123"`.
  - `loadEnv without a file does nothing`: `loadEnv(join(tmpdir(), "no-such.env"))` doesn't throw.
  - `loadEnv reads a file`: write `JOB_SCRAPPER_TEST_VALUE=42` to a temp file, then `loadEnv(file)` gives `process.env.JOB_SCRAPPER_TEST_VALUE === "42"`. Delete the variable afterwards.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement**
  - `loadEnv` runs `existsSync(path) && process.loadEnvFile(path)`.
  - `readLlmConfig` checks the names in order: `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`.
  - **`.env.example`:** the keys from the spec, with comments, and no values for secrets.
    - `LLM_PROVIDER=anthropic` and `LLM_MODEL=claude-haiku-5-5`.
    - The SMTP and sending keys for phase 010.
    - `RESUME_PATH=artifacts/resume.pdf`.
  - **`.gitignore`:** add `.env`.
  - **Constitution:** rewrite rule 5 and add to rule 6 as the spec states, each with a one-line "why".

- [ ] **Step 4: Verify**
  - Run: `npm test`. Expected: PASS.
  - Run: `touch .env && git check-ignore -q .env && echo ignored; rm .env`. Expected: `ignored`. Delete `.env` only if this step created it: check first with `test -e .env`.
  - Run: `git status --short`. Expected: `.env.example` listed, no `.env`.

- [ ] **Step 5: Commit**
  `git add src/infrastructure/config .env.example .gitignore specs/constitution.md && git commit -m "Read AI settings from a git-ignored .env"`

---

### Task 7: The EmailWriter port and the Anthropic adapter

**Files:**
- Create: `src/application/EmailWriter.ts`
- Create: `src/infrastructure/llm/AnthropicEmailWriter.ts`, `src/infrastructure/llm/createEmailWriter.ts`
- Test: `src/infrastructure/llm/AnthropicEmailWriter.test.ts`, `src/infrastructure/llm/createEmailWriter.test.ts`
- Modify: `package.json`, via `npm install @anthropic-ai/sdk`.

**Interfaces:**
- Consumes: `EmailPrompt` (Task 4). `createEmailWriter` declares its own `{ provider; model; apiKey }` parameter type instead of importing `LlmConfig`, because infrastructure folders don't import each other. `main.ts` passes the `LlmConfig` from Task 6, which has the same shape.
- Produces:
  ```ts
  // application/EmailWriter.ts
  export interface WrittenEmail { subject: string; body: string; inputTokens: number; outputTokens: number }
  /** Port: writes one e-mail from a provider-neutral prompt. */
  export interface EmailWriter { write(prompt: EmailPrompt): Promise<WrittenEmail> }
  // infrastructure/llm
  export class AnthropicEmailWriter implements EmailWriter { constructor(model: string, client: Anthropic) }
  export function createEmailWriter(config: { provider: string; model: string; apiKey: string }): EmailWriter;
  ```
- **Request** (`client.messages.create`):
  ```ts
  { model, max_tokens: 4000, system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    output_config: { effort: "low", format: { type: "json_schema", schema: {
      type: "object", additionalProperties: false, required: ["subject", "body"],
      properties: { subject: { type: "string" }, body: { type: "string" } } } } } }
  ```
  If the installed SDK's types reject this `format` shape, use the documented `zodOutputFormat` helper with `client.messages.parse`, adding `zod`. Record that as a ruling.
- **Error messages:**
  - `stop_reason === "refusal"` → `The AI declined to write this e-mail.`
  - `stop_reason === "max_tokens"` → `The AI's reply was cut off.`
  - Text that isn't JSON with string `subject` and `body` → `The AI replied in an unexpected format.`
  - `Anthropic.AuthenticationError` → `The AI provider rejected LLM_API_KEY. Check it in .env.`
  - Other errors are rethrown unchanged.

- [ ] **Step 1: Write the failing tests**
  - **`AnthropicEmailWriter.test.ts`:** use a stub client. It's an object with `messages.create`, recording the request and returning a canned response; cast it with `as unknown as Anthropic`.
    - `sends the prompt with JSON output and low effort`: the recorded request has `model "m"`, `system` equal to `prompt.system`, a user message equal to `prompt.user`, `output_config.effort "low"` and `output_config.format.type "json_schema"`.
    - `returns subject, body and token counts`: a response with `stop_reason "end_turn"`, a text block `{"subject":"S","body":"B"}` and `usage { input_tokens: 1200, output_tokens: 300 }` gives `{ subject: "S", body: "B", inputTokens: 1200, outputTokens: 300 }`.
    - The error messages above for `refusal`, `max_tokens`, `"not json"` and `{"subject":1}`.
    - `explains a rejected key`: the stub throws an `Anthropic.AuthenticationError`, built with the SDK's constructor (check its signature in `node_modules/@anthropic-ai/sdk`). The call rejects with `The AI provider rejected LLM_API_KEY. Check it in .env.`
  - **`createEmailWriter.test.ts`:**
    - `anthropic gives an AnthropicEmailWriter`: `createEmailWriter({ provider: "anthropic", model: "m", apiKey: "k" }) instanceof AnthropicEmailWriter`. The client is created but no call is made.
    - `an unknown provider is refused`: `provider "openai"` throws `Unsupported LLM_PROVIDER "openai". Supported: anthropic.`

- [ ] **Step 2: Install the SDK, run the tests and confirm they fail**
  - Run: `npm install @anthropic-ai/sdk`.
  - Run: `npm test`. Expected: FAIL, because the modules can't be found.

- [ ] **Step 3: Implement the port, the adapter and the factory**
  - Use the first content block with `type === "text"`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit**
  `git add src/application/EmailWriter.ts src/infrastructure/llm package.json package-lock.json && git commit -m "Write e-mails through a provider-neutral port, with an Anthropic adapter"`

---

### Task 8: PrepareDrafts, the profile source and the sample profile

**Files:**
- Create: `src/application/ProfileSource.ts`, `src/application/PrepareDrafts.ts`
- Test: `src/application/PrepareDrafts.test.ts`
- Create: `src/infrastructure/profile/FileProfileSource.ts`
- Test: `src/infrastructure/profile/FileProfileSource.test.ts`
- Create: `profile.example.md`

**Interfaces:**
- Consumes:
  - `parseProfile` (Task 2), `mentionsTimeZone` (Task 2), `checkEmailStyle` (Task 3), `buildEmailPrompt` and `withRetryProblems` (Task 4);
  - `createDraft` (Task 5), `EmailWriter` (Task 7);
  - `ContactRepository.findAll("new")`, `PostRepository.findAllWithIds` and `Post.language` (Task 1);
  - `Logger`.
- Produces:
  ```ts
  export interface ProfileSource { load(): Promise<string> }
  export interface PrepareDraftsSummary { drafted: number; withWarnings: number; withoutPost: number; inputTokens: number; outputTokens: number }
  export class PrepareDrafts {
    constructor(contacts: ContactRepository, posts: PostRepository, profiles: ProfileSource, writer: EmailWriter, logger: Logger, now?: () => Date);
    execute(): Promise<PrepareDraftsSummary>;
  }
  export class FileProfileSource implements ProfileSource { constructor(path?: string /* "data/profile.md" */) }
  ```

- [ ] **Step 1: Write the failing tests**
  - **`PrepareDrafts.test.ts`:** use fakes in the style of `SyncContacts.test.ts`.
    - **Fake writer:** returns queued `WrittenEmail`s, or throws a queued error, and records each prompt.
    - **Fake contacts repository:** holds `StoredContact`s and records `createDraft` calls. It flips the contact to `drafted`.
    - **Fake posts repository:** returns `StoredPost`s.
    - **Fake profile source:** returns fixture text with city `Lisbon`.
    - **Fixture email:** `good = { subject: "Senior .NET role", body: <80 plain words>, inputTokens: 1000, outputTokens: 200 }`.
  - Tests:
    - `drafts with the post's language and appends the signature`: contact 1 (`jobs@acme.io`) is linked to a Portuguese job post. `createDraft` is called with:
      - `(1, { to: "jobs@acme.io", subject: good.subject, body: good.body + "\n\n" + signature }, { language: "pt", warnings: [] }, now)`.

      The writer's prompt `user` contains `"Portuguese"`, and doesn't contain `"jobs@acme.io"`.
    - `uses the earliest post`: a contact linked to posts 5 and 9 gives a prompt containing post 5's body.
    - `allows the location only when the post mentions time zones`: a post with `"EST overlap"` gives a prompt containing `"based in Lisbon"`, and a post without it doesn't.
    - `retries once with the problems`: the writer returns a body with `"—"`, then `good`. There are two writer calls; the second prompt contains `- Use plain punctuation`, and the draft has no warnings.
    - `keeps a draft that fails twice, with warnings`: two bad replies give a draft whose `meta.warnings` equals the second check's problems, and the summary has `withWarnings: 1`.
    - `an AI error stops the run; a rerun continues`: with contacts 1 and 2, the writer returns `good`, then throws `new Error("boom")`. `execute()` rejects with `boom`, and only contact 1 got `createDraft`. A second `execute()` with the writer returning `good` drafts contact 2 only.
    - `a missing or broken profile stops before any AI call`: the profile source throws, or returns text without `## Skills`. `execute()` rejects, and the writer is never called.
    - `a contact without a post is counted, not drafted`: `withoutPost: 1`, plus a `warn` log `"Contact without a post, no draft"`.
    - `sums tokens and logs the summary`: two drafts give `inputTokens: 2000, outputTokens: 400`, and one `info` `"Drafts prepared"` whose fields equal the summary.
  - **`FileProfileSource.test.ts`:** reads an existing file. A missing file rejects with `` `Profile ${path} not found. Copy profile.example.md there and fill it in.` ``

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the modules can't be found.

- [ ] **Step 3: Implement**
  - **`PrepareDrafts.execute`:**
    1. Load and parse the profile.
    2. Load the posts into a `Map`.
    3. For each `findAll("new")` contact, oldest first, take `posts[0]` and its post.
    4. Build `mayMentionLocation = mentionsTimeZone(post.body)` and `language = post.language`, then the prompt.
    5. Call `write`. If `checkEmailStyle` returns problems, call `write(withRetryProblems(prompt, problems))` once and re-check. The second problems become the warnings.
    6. `createDraft` with the body plus `"\n\n"` plus the signature.
    7. Log at `debug` per draft: `{ contactId, language, inputTokens, outputTokens, warnings: n }`.
  - **`profile.example.md`:** a filled-in **fictional** profile (Alex Doe, Lisbon) in the exact heading format, with a short comment on top explaining each section and the rule that only these facts are used.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit**
  `git add src/application src/infrastructure/profile profile.example.md && git commit -m "Draft an AI-written e-mail for every new contact"`

---

### Task 9: ReviewDrafts use case

**Files:**
- Create: `src/application/DraftReviewer.ts`, `src/application/ReviewDrafts.ts`
- Test: `src/application/ReviewDrafts.test.ts`

**Interfaces:**
- Consumes: `findDrafts`, `approveDraft` and `dismissDraft` (Task 5), `Contact.create` (phase 008), `Logger`.
- Produces:
  ```ts
  export type ReviewDecision = { kind: "approve"; content: DraftContent } | { kind: "skip" } | { kind: "never" } | { kind: "quit" };
  export interface DraftReviewer {
    review(draft: Draft, position: { index: number; total: number }, problem?: string): Promise<ReviewDecision>;
  }
  export interface ReviewSummary { approved: number; skipped: number; never: number; remaining: number }
  export class ReviewDrafts { constructor(contacts: ContactRepository, reviewer: DraftReviewer, logger: Logger, now?: () => Date); execute(): Promise<ReviewSummary> }
  ```

- [ ] **Step 1: Write the failing tests**
  - Use a fake reviewer with queued decisions, recording `(draft.id, index, total, problem)`.
  - Use a fake repository with drafts 1–3. Its `approveDraft` throws `Address taken@x.io already belongs to contact #9.` when `to === "taken@x.io"`.
  - Tests:
    - `applies each decision`: approve, skip, never give the matching calls, `{ approved: 1, skipped: 1, never: 1, remaining: 0 }`, and positions `1/3, 2/3, 3/3`.
    - `quit leaves the rest`: skip, quit give `{ skipped: 1, remaining: 2, approved: 0, never: 0 }`.
    - `a failed approval asks again with the reason`: approve(`taken@x.io`), skip, quit. Draft 1 is shown twice, the second time with the error as `problem`. The summary is `{ approved: 0, skipped: 1, remaining: 2, never: 0 }`.
    - `an invalid edited address is refused before storage`: approve(`not-an-email`), quit. `approveDraft` isn't called, and the second `problem` matches `/Invalid e-mail address/`.
    - `the approved address is normalised`: `" HR@Acme.io "` is stored as `"hr@acme.io"`.
    - `no drafts`: the reviewer is never called, and the summary is all zeros.
    - `logs the summary`: one `info` `"Review finished"`.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement `ReviewDrafts.execute`**
  - Load the drafts once.
  - For each draft, loop:
    1. Ask the reviewer, passing the last `problem`.
    2. **On approve:** normalise with `Contact.create({ email: to }).email`, then `approveDraft`. If either throws, set `problem` and ask again.
    3. **On skip or never:** `dismissDraft`.
    4. **On quit:** count the undecided drafts, including this one, as `remaining`, and stop.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/application && git commit -m "Review drafts one by one before they reach the outbox"`

---

### Task 10: Terminal reviewer, CLI, docs and checks

**Files:**
- Create: `src/infrastructure/terminal/TerminalDraftReviewer.ts`
- Modify:
  - `src/cliArgs.ts`: add `"--prepare"` and `"--review"`.
  - `src/cliArgs.test.ts`: the two unknown-option tests use `"--send"` instead of `"--prepare"`.
  - `src/main.ts`, `package.json`, `README.md`, `specs/README.md`, and `specs/009-ai-drafts/spec.md` (status Implemented).
  - `specs/009-ai-drafts/tasks.md`: tick the tasks.

**Interfaces:**
- Consumes:
  - `DraftReviewer` (Task 9), `parseMessage`/`formatMessage` (Task 3), `PrepareDrafts` and `FileProfileSource` (Task 8);
  - `loadEnv` and `readLlmConfig` (Task 6), `createEmailWriter` (Task 7);
  - `ReviewDrafts` (Task 9), `SyncContacts` (phase 008).
- Produces: `class TerminalDraftReviewer implements DraftReviewer { constructor(options?: { input?; output?; editor? }); close(): void }`.

- [ ] **Step 1: Write the terminal reviewer.** It is thin I/O, checked by hand (constitution rule 3).
  - **Display:**
    - `Draft <i> of <n> → <to> (<name ?? "no name">) [<language>]`;
    - each post URL, or `post #<id>`;
    - each warning as `! <warning>`, and `problem` as `! <problem>`;
    - then `Subject: …`, a blank line and the body.
  - **Prompt:** `[a]pprove [e]dit [s]kip [n]ever [q]uit > ` through `readline/promises`, using the first character of the reply. EOF counts as quit, and any other reply asks again.
  - **Edit:**
    1. Write `formatMessage({ to, subject, body })` to `join(tmpdir(), "job-scrapper-draft-<id>.txt")`.
    2. Run `spawnSync(editor, [file], { stdio: "inherit", shell: process.platform === "win32" })`. The editor defaults to `process.env.EDITOR`, or `notepad` on Windows and `vi` elsewhere.
    3. Read the file back and `parseMessage` it. On success, replace the shown content. On error, print `! <message>` and keep the old content.
    4. Show the draft again.

- [ ] **Step 2: Wire the CLI**
  - **`main.ts`:**
    - Call `loadEnv()` first.
    - `const DB_PATH = process.env.DB_PATH ?? "data/posts.db"`.
    - **`case "--prepare"`:** `const writer = createEmailWriter(readLlmConfig())`, then run `SyncContacts`, then `PrepareDrafts(contacts, repository, new FileProfileSource(), writer, new ConsoleLogger("drafts", logLevel))`. `readLlmConfig()` runs only here, so other commands don't need `.env`.
    - **`case "--review"`:** run `ReviewDrafts` with a `TerminalDraftReviewer`, closing it in `finally`.
  - **`package.json`:** `"outreach": "tsx src/main.ts --prepare && tsx src/main.ts --review"`.
  - Update `src/cliArgs.test.ts`, then run `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 3: Checks that cost nothing.** Run them in bash with `.superpowers/sdd/plan/check.db` copied from `data/posts.db` and `export DB_PATH=` that copy:
  - `npm start -- --contacts | tail -1` with no `.env` present. Expected: `61 contacts.`, so the contact commands work without settings.
  - `npm start -- --prepare` with no `.env`. Expected: `Missing LLM_PROVIDER in .env. See "Settings (.env)" in the README.`, exit code 1.
  - `LLM_PROVIDER=openai LLM_MODEL=x LLM_API_KEY=k npm start -- --prepare`. Expected: `Unsupported LLM_PROVIDER "openai". Supported: anthropic.`, exit code 1.
  - `npm start -- --send`. Expected: `Unknown option --send.`
  - The `lang` migration on the copy: `npx tsx -e` with a read-only query `SELECT lang, count(*) FROM posts GROUP BY lang`. Expected: `en 91`.

- [ ] **Step 4: Paid check. Stop and ask the user first.** This needs the user's `.env` (with a real `LLM_API_KEY`) and `data/profile.md`, and costs about 4 cents.
  - If the user approves and the files exist, then on the database copy:
    - **Prepare:** `npm start -- --prepare`. Expected: `Drafts prepared drafted=61 withoutPost=0`, plus token totals. Read 5 drafts with `--review` and `q` and report them to the user.
    - **Prepare again:** `npm start -- --prepare`. Expected: `drafted=0`.
    - **Review:** `printf 's\nn\na\nq\n' | npm start -- --review`. Expected: `skipped=1 never=1 approved=1 remaining=58`.
  - If the user declines or the files are missing, record it in the ledger and in the final report as not run.
  - **The edit flow** is checked by the user in their own terminal.

- [ ] **Step 5: Docs**
  - **README:**
    - **"Settings (.env)":** copy commands for PowerShell and bash; every key and where to get it; the table of which commands need which keys; how to check; never commit it; how to revoke a key.
    - **"Profile":** copy `profile.example.md` to `data/profile.md`; what each section is for; that only these facts are used.
    - **"Drafts and review":** `--prepare` (it syncs first, costs about 0.05 cents per draft, and an API error stops it while a rerun continues), the review keys, warnings, language, and that nothing is sent yet.
    - Update `npm run outreach`, Quick start, the scripts table, the structure block, and `DB_PATH`.
  - **Specs:** add the `specs/README.md` row `| 009 | [Email outreach: AI-written drafts](009-ai-drafts/spec.md) | Implemented |`, mark the spec Implemented, and tick `tasks.md`.

- [ ] **Step 6: Commit**
  `git add src package.json README.md specs && git commit -m "Add --prepare and --review to the CLI"`
