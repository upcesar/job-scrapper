# 010 – Sending Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send approved outbox e-mails through the Hostinger mailbox. They go one at a time with the resume attached, paced and capped, safe across crashes and retries. A start-up guard turns a malformed `.env` into one clear error instead of a stack trace or silently wrong values.

**Architecture:**
- **Domain:** pure sending rules only: backoff, caps, delay and Message-ID. The `.env` text checks and the SMTP error classes are infrastructure details. They live, still pure and unit tested, next to the adapters that need them, in `infrastructure/config/` and `infrastructure/email/`.
- **Application:** `SendOutbox` and `SendTestEmail`, behind a `MailSender` port and pacing ports (`Clock`, `Sleep`, `Random`).
- **Persistence:** outbox send transitions in `SqliteContactRepository`, each written in one transaction with the contact's status.
- **Infrastructure:** nodemailer is used only in `infrastructure/email/`, and the bootstrap guard lives in `infrastructure/config/env.ts` and `main.ts`.

**Tech Stack:** TypeScript ESM, `node:sqlite`, `node:test`, `node:util` (`parseEnv`), `node:crypto` (`randomUUID`). New dependencies: `nodemailer`, plus `@types/nodemailer` (dev).

**Spec:** [spec.md](spec.md). Overall design: [../008-email-outreach/design.md](../008-email-outreach/design.md).

## Global Constraints
- **Constitution:**
  - `domain` imports nothing outside `domain`, and `application` imports only `domain`.
  - `infrastructure` folders don't import each other; `email/` is a new folder.
  - `main.ts` is the only composition root.
  - nodemailer is imported **only** in `src/infrastructure/email/`.
- **Done means** `npm test` and `npm run typecheck` both pass.
- **SMTP:** `smtp.hostinger.com:465`, TLS with certificate checks on. From is `"MAIL_FROM_NAME" <SMTP_USER>`. One recipient, no CC or BCC, plain text, the resume attached.
- **Pacing and retries:**
  - Caps count `sent` rows in rolling windows: the last 60 minutes and the last 24 hours. Defaults are `SEND_DAILY_CAP=15` and `SEND_HOURLY_CAP=10`.
  - The delay is a random `SEND_DELAY_MIN_S`–`SEND_DELAY_MAX_S` (defaults 30 and 90) between sends, never after the last one.
  - Backoff is 5 minutes, then 30 minutes; after the 3rd failed attempt the row is `failed`.
- **No secrets anywhere:** no `.env` value, and never `SMTP_PASS`, appears in a log line or an error message. Send logs carry the outbox id, the recipient's **domain** and the SMTP response code.
- **Commits** have a one-line message and no `Co-Authored-By` line.
- **Tests** use invented addresses (`@example.com`, `@acme.io`). No test opens a network connection.
- **Real sends** (`--test-email`, `--send` against Hostinger) run only after the user approves, with the user's own `.env`.

## Review Focus
1. **A crash between claiming and recording.** The row stays `sending`, the next run reports it and never resends it, and `--outbox-resolve` settles it. Covered in Tasks 5 and 7.
2. **Two `--send` runs at once.** No row is claimed twice. Covered in Task 5, with two repositories on one file.
3. **A contact marked `do_not_contact`, or moved back to `drafted`, after approval.** It is never sent to. A move while its row is `sending` is refused. Covered in Tasks 5 and 7.
4. **The password changes mid-run** (an auth error after one send). The run stops, the claimed row is released without counting the attempt, and nothing is marked failed. Covered in Task 7.
5. **A `.env` that is a folder, UTF-16, BOM-prefixed or junk-filled.** One line and exit code 1, with no stack trace and no value shown, even for `--contacts`. Covered in Tasks 1, 2 and 9.

## Rulings carried from the spec, from checks run while planning
- **A key set twice:** Node 26's `process.loadEnvFile` keeps the **last** value (`K1=first`, `K1=second` gives `second`). The duplicate message is therefore `Line N: KEY is set twice; the last value is used.` The spec said "first"; this matches what Node does.
- **A UTF-8 BOM:** `loadEnvFile` keeps the BOM inside the first key's name (`"﻿K5"`), so that key is silently lost. `loadEnv` therefore doesn't call `process.loadEnvFile`. It strips the BOM, parses with `util.parseEnv`, and assigns only the keys not already in `process.env`, so values already set in the environment still win. This keeps the spec's promise that "a UTF-8 BOM is accepted".
- **Leaving `queued` by hand:** a `--mark` move away from `queued` to `emailed` (the user sent it by hand) also cancels the pending row. The spec names only `drafted` and `do_not_contact`, but an orphan `pending` row would otherwise sit there forever.

---

### Task 1: `.env` text checks (infrastructure/config)

**Files:**
- Create: `src/infrastructure/config/envFile.ts`. It is pure and imports nothing outside `config/`.
- Test: `src/infrastructure/config/envFile.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface EnvProblem { line: number; message: string }
  /** Problems Node would silently accept or misread. Empty when the text is fine. */
  export function checkEnvText(text: string): EnvProblem[];
  /** For each key not in `known`: "<KEY>: unknown setting." plus " Did you mean <K>?" when one is close. */
  export function unknownKeys(keys: readonly string[], known: readonly string[]): string[];
  ```

- [ ] **Step 1: Write the failing tests**
  - **`checkEnvText`:**
    - `a clean file passes`: comments, blank lines, `export LLM_MODEL=x`, `K="a=b # c"`, `K2=v # comment`, a UTF-8 BOM at the start, and CRLF endings → `[]`.
    - `UTF-16 is reported once`: `"L\u0000L\u0000M\u0000=\u00001\u0000"` and `"��L\u0000"` → `[{ line: 1, message: ".env is saved as UTF-16. Save it as UTF-8 (in PowerShell: Set-Content -Encoding utf8)." }]`.
    - `a junk line`: `"A=1\nthis line is junk\n"` → `[{ line: 2, message: "Line 2 is not KEY=value." }]`.
    - `a key starting with a digit or containing a space`: `"1A=x"` and `"MY KEY=x"` → `Line 1 is not KEY=value.`
    - `an unclosed quote`: `'LLM_MODEL="unclosed'` → `[{ line: 1, message: "Line 1: the value of LLM_MODEL has no closing quote." }]`. The same applies for `'` and a backtick.
    - `a key set twice`: `"K=1\nK=2"` → `[{ line: 2, message: "Line 2: K is set twice; the last value is used." }]`.
    - `messages never contain values`: for `SMTP_PASS="s3cret` (unclosed), no message includes `s3cret`.
  - **`unknownKeys`**, with `known = ["LLM_API_KEY", "LLM_MODEL", "SMTP_PASS"]`:
    - `["LLM_APIKEY"]` → `["LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?"]`
    - `["FOO_BAR"]` → `["FOO_BAR: unknown setting."]`
    - `["LLM_MODEL"]` → `[]`

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement**
  - **Encoding:** the UTF-16 check comes first (any `\u0000`, or a leading `�`) and returns only that problem.
  - **Lines:** strip a leading `﻿`, split on `\r?\n`, and match lines with `/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/`.
  - **Unclosed quote:** the trimmed value starts with `"`, `'` or `` ` `` and doesn't contain the same character again.
  - **"Close" key:** a Levenshtein distance ≤ 2, or the same text once `_` is removed. Keep the smallest.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit.**
  `git add src/infrastructure/config && git commit -m "Check .env text for problems Node would accept silently"`

---

### Task 2: The bootstrap guard

**Files:**
- Modify: `src/infrastructure/config/env.ts` (`loadEnv` and `EnvFileError`)
- Test: `src/infrastructure/config/env.test.ts` (append)
- Modify: `src/main.ts` (one guarded bootstrap)
- Create: `src/infrastructure/config/knownKeys.ts`, with `KNOWN_ENV_KEYS`: every key in `.env.example`, plus `DB_PATH`, `LOG_LEVEL`, `SEND_DELAY_MIN_S`, `SEND_DELAY_MAX_S`, `EDITOR`

**Interfaces:**
- Consumes: `checkEnvText` and `unknownKeys` (Task 1).
- Produces:
  ```ts
  export class EnvFileError extends Error {} // message: one line per problem, prefixed ".env: "
  /** Reads, checks, then applies the file; existing process.env values win. Returns warnings (unknown keys). No file → []. */
  export function loadEnv(path?: string, env?: NodeJS.ProcessEnv): string[];
  ```

- [ ] **Step 1: Write the failing tests**
  - `a folder named .env is a clear error`: `loadEnv(dir)` throws `EnvFileError`, message `Could not read .env: EISDIR.`
  - `a UTF-16 file is a clear error`: write `Buffer.from("﻿LLM_MODEL=x", "utf16le")`; it throws `EnvFileError` with a message including `saved as UTF-16`.
  - `broken lines are all listed and nothing is applied`: `"A_TEST=1\njunk\nB_TEST=\"open"`. The message includes `Line 2 is not KEY=value.` and `Line 3: the value of B_TEST has no closing quote.`, and `env.A_TEST` is `undefined`.
  - `a UTF-8 BOM no longer hides the first key`: `"﻿JS_BOM_TEST=ok"` → `env.JS_BOM_TEST === "ok"`.
  - `existing values win`: `env = { K_TEST: "shell" }` and a file `K_TEST=file` → `"shell"`.
  - `unknown keys come back as warnings`: `LLM_APIKEY=x` → `["LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?"]`, and the value is still applied.
  - `no secret in the message`: a file `SMTP_PASS="hunter2` throws, and the message doesn't contain `hunter2`.
  - **Existing tests:** keep "loadEnv without a file does nothing" and "loadEnv reads a file". Pass an `env` object instead of touching `process.env` where you can.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL. The first test gets a raw `EISDIR` error (not `EnvFileError`), and the BOM key is missing.

- [ ] **Step 3: Implement `loadEnv`**
  1. `existsSync(path)`, or return `[]`.
  2. `readFileSync(path)` as a Buffer. On error, throw `EnvFileError("Could not read .env: " + code + ".")`.
  3. UTF-16 if it starts with the `FF FE` or `FE FF` bytes, or holds NUL bytes, decoding with `latin1` so that `checkEnvText` sees the NULs. Otherwise decode as UTF-8.
  4. Run `checkEnvText`. Duplicate-key messages aren't fatal: put them with the warnings and treat only the other problems as errors. The ruling is that a duplicate still loads fine, so it shouldn't stop the run.
  5. `parseEnv(text without BOM)`, then assign the keys that are missing from `env`.
  6. Return the warnings: duplicates plus `unknownKeys(Object.keys(parsed), KNOWN_ENV_KEYS)`.

- [ ] **Step 4: Rework the `main.ts` bootstrap**
  - Move `loadEnv()` and the creation of the repositories inside the existing `try`.
  - Log each returned warning with `logger.warn(".env warning", { problem })`.
  - In `catch`, the `error` line stays as it is, and the stack goes at `debug` only, as today.
  - Add `process.on("unhandledRejection", fail)` and `process.on("uncaughtException", fail)`, where `fail` logs the same one line and sets `process.exitCode = 1`.
  - `DB_PATH` is read after `loadEnv`, inside the `try`.

- [ ] **Step 5: Verify**
  - Run: `npm test` and `npm run typecheck`. Expected: both PASS.
  - Run, from a temp copy of the database, `mkdir .env && npm start --silent -- --contacts; echo "exit=$?"; rmdir .env`. Check first that `.env` doesn't exist. Expected: one `ERROR [main] Run failed error="Could not read .env: EISDIR."` line, no stack, `exit=1`.

- [ ] **Step 6: Commit.**
  `git add src && git commit -m "Stop with one clear line when .env is unreadable or malformed"`

---

### Task 3: Send settings and the resume check

**Files:**
- Modify: `src/infrastructure/config/env.ts` (`readSendConfig` and `checkResume`)
- Test: `src/infrastructure/config/env.test.ts` (append)
- Modify: `.env.example` (add `SEND_DELAY_MIN_S=30` and `SEND_DELAY_MAX_S=90`, with comments)

**Interfaces:**
- Produces:
  ```ts
  export interface SendConfig {
    smtp: { host: string; port: number; user: string; pass: string };
    fromName: string; resumePath: string;
    caps: { daily: number; hourly: number };
    delay: { minS: number; maxS: number };
  }
  export function readSendConfig(env?: Record<string, string | undefined>): SendConfig;
  /** Throws unless an existing .pdf under 5 MB; returns { path, fileName }. */
  export function checkResume(path: string): { path: string; fileName: string };
  ```

- [ ] **Step 1: Write the failing tests**
  - `reads every value`: a full env → the exact object. The numbers are parsed, and `fromName` is trimmed.
  - `defaults for the optional numbers`: without `SEND_*` it gives caps `15` and `10`, and delay `30` and `90`. `SMTP_HOST` defaults to `smtp.hostinger.com` and `SMTP_PORT` to `465`.
  - `names the first missing required value`: without `SMTP_PASS` it throws `Missing SMTP_PASS in .env. See "Settings (.env)" in the README.` The required keys are `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM_NAME` and `RESUME_PATH`, in that order.
  - `typed values`:
    - `SMTP_PORT=abc` and `SMTP_PORT=70000` both give `SMTP_PORT must be a whole number from 1 to 65535.`
    - `SEND_DAILY_CAP=0` and `SEND_DAILY_CAP=1.5` both give `SEND_DAILY_CAP must be a whole number of at least 1.`
    - min 90 with max 30 gives `SEND_DELAY_MIN_S must not be greater than SEND_DELAY_MAX_S.`
    - `SMTP_USER=notanemail` gives `SMTP_USER must be an e-mail address.`
  - `never echoes a value`: with `SMTP_PASS=hunter2` and a bad port, the message has no `hunter2`, and none of the messages contain `abc`.
  - **`checkResume`:**
    - a temp `cv.pdf` → `{ path, fileName: "cv.pdf" }`;
    - a missing file → `Resume not found at <path>. Set RESUME_PATH in .env.`;
    - `cv.docx` → `The resume must be a PDF: <path>.`;
    - a 6 MB file → `The resume is larger than 5 MB: <path>.`

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because `readSendConfig` isn't exported.

- [ ] **Step 3: Implement.** Reuse the `read` helper from `readLlmConfig` for the required keys. For numbers, use `/^\d+$/` and then range checks. The e-mail check matches `/^[^@\s]+@[^@\s]+\.[^@\s]+$/`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit.**
  `git add src/infrastructure/config .env.example && git commit -m "Read and check the sending settings"`

---

### Task 4: Sending rules (domain)

**Files:**
- Create: `src/domain/sending.ts`
- Test: `src/domain/sending.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function backoffDelayMs(attempt: number): number | null;   // 1 → 300_000, 2 → 1_800_000, ≥3 → null
  export function capsAllow(sent: { lastHour: number; lastDay: number }, caps: { hourly: number; daily: number }): "ok" | "hourly-cap" | "daily-cap";
  export function randomDelayMs(minS: number, maxS: number, random: () => number): number;  // round(min + r*(max-min)) * 1000
  export function messageIdFor(uuid: string, fromAddress: string): string;                  // `<${uuid}@${domain}>`
  ```

- [ ] **Step 1: Write the failing tests**
  - `backoffDelayMs`: 1, 2, 3 and 4 give `300000`, `1800000`, `null`, `null`.
  - `capsAllow`:
    - `{ lastHour: 9, lastDay: 14 }` → `"ok"`;
    - `{ lastHour: 10, lastDay: 3 }` → `"hourly-cap"`;
    - `{ lastHour: 2, lastDay: 15 }` → `"daily-cap"`;
    - with both over, `"daily-cap"` (the longer wait is reported).
  - `randomDelayMs(30, 90, () => 0)` gives `30000`, `() => 0.5` gives `60000`, and `() => 0.9999` gives `90000`.
  - `messageIdFor("abc", "Me@Mail.Example.com")` gives `"<abc@mail.example.com>"`.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement** the five pure functions.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit.**
  `git add src/domain && git commit -m "Add the pacing, retry and Message-ID rules for sending"`

---

### Task 5: Outbox send transitions in SQLite

**Files:**
- Modify: `src/application/ContactRepository.ts` (types and methods)
- Modify: `src/infrastructure/persistence/SqliteContactRepository.ts`
- Modify: `src/infrastructure/persistence/SqlitePostRepository.ts` (`busy_timeout` only)
- Modify: the fake repositories in `src/application/*.test.ts` (add the new methods as `notUsed`)
- Test: `src/infrastructure/persistence/SqliteContactRepository.test.ts` (append)

**Interfaces:**
- Produces:
  ```ts
  export type OutboxStatus = "draft" | "pending" | "sending" | "sent" | "failed" | "cancelled";
  export interface OutboxRow {
    id: number; contactId: number; kind: string; to: string; subject: string; body: string;
    messageId: string | null; status: OutboxStatus; attempts: number; notBefore: Date;
    lastError: string | null; sentAt: Date | null;
  }
  export interface ClaimedMail { id: number; contactId: number; to: string; subject: string; body: string; messageId: string; attempts: number }
  // on ContactRepository:
  findStuck(): Promise<OutboxRow[]>;                                      // status 'sending'
  sentSince(at: Date): Promise<number>;                                   // status 'sent' AND sent_at >= at
  countDue(now: Date): Promise<number>;                                   // what claimNext could pick
  /** One transaction: oldest pending row with not_before <= now whose contact is queued → sending, attempts+1, message_id = COALESCE(message_id, ?). */
  claimNext(now: Date, messageId: string): Promise<ClaimedMail | null>;
  /** One transaction: sending → sent + sent_at; contact queued → emailed; event "sent #<id>". */
  markSent(id: number, at: Date): Promise<void>;
  deferSend(id: number, notBefore: Date, error: string): Promise<void>;   // sending → pending
  failSend(id: number, error: string): Promise<void>;                     // sending → failed
  releaseClaim(id: number): Promise<void>;                                // sending → pending, attempts-1
  listOutbox(statuses: readonly OutboxStatus[]): Promise<OutboxRow[]>;    // oldest first
  /** "sent": sending → like markSent. "retry": sending|failed → pending, not_before = at; failed also resets attempts to 0. */
  resolveOutbox(id: number, outcome: "sent" | "retry", at: Date): Promise<void>;
  ```
- **Errors**, each writing nothing:
  - `Outbox row <id> is not being sent.` for `markSent`, `deferSend`, `failSend`, `releaseClaim`, and `resolveOutbox(…, "sent")` on a row that isn't `sending`;
  - `Outbox row <id> is not stuck or failed.` for `retry`;
  - `Contact <id> has an e-mail being sent; settle it with --outbox-resolve first.` from `changeStatus`.
- **`changeStatus` side effects**, in its transaction, when `from === "queued"`:
  - a `sending` row → the error above;
  - `to === "drafted"` → `pending` rows become `draft`;
  - any other `to` → `pending` rows become `cancelled`. This is the ruling above.

- [ ] **Step 1: Write the failing tests.** Use a helper `queued()`: link `jane()`, `createDraft`, `approveDraft`, so that contact 1 is `queued` and row 1 is `pending` with `not_before = at`.
  - `claimNext takes the due row and stamps it`: `claimNext(at2, "<m1@x.io>")` gives `{ id: 1, contactId: 1, to: "jobs@acme.io", messageId: "<m1@x.io>", attempts: 1, … }`. The raw row is `status 'sending'`.
  - `claimNext keeps an existing Message-ID`: claim, `releaseClaim`, then claim with `"<m2@x.io>"`. The `messageId` is still `"<m1@x.io>"`, and `attempts` is 1.
  - `claimNext skips rows not yet due and contacts not queued`: with `not_before` in the future it returns `null`; after `changeStatus(1, "queued", "do_not_contact")` it also returns `null`.
  - `two repositories never claim the same row`: two `SqliteContactRepository(path)` call `claimNext` in turn. The first gets row 1, the second `null`.
  - `markSent records the send`: the row is `sent` with `sent_at = at2`, the contact is `emailed`, and the last event note is `"sent #1"`. `sentSince(at)` is 1, and `sentSince(later)` is 0.
  - `deferSend and failSend`: defer puts the row back to `pending` with `not_before` and `last_error` set, and `countDue(before that time)` is 0. Fail gives `failed`.
  - `findStuck and resolveOutbox`:
    - a claimed row shows in `findStuck`;
    - `resolveOutbox(1, "sent")` marks it sent, with the contact `emailed`;
    - on another queued contact, `resolveOutbox(2, "retry")` makes it `pending`;
    - a `failed` row with `retry` gets `attempts` 0;
    - `resolveOutbox` on a `pending` row rejects with `Outbox row 1 is not stuck or failed.`
  - `changeStatus from queued`:
    - `drafted` makes the row a `draft`, and it appears in `findDrafts()`;
    - `do_not_contact` makes it `cancelled`;
    - `emailed` makes it `cancelled`;
    - with the row claimed, the move rejects with the "being sent" error, and the status is unchanged.
  - `a phase 009 database opens and sends`: create the outbox with the 009 schema through the current constructor, approve a draft, reopen, then `claimNext` works. This checks that the new index is created with `IF NOT EXISTS`.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because `claimNext is not a function`.

- [ ] **Step 3: Implement**
  - `PRAGMA busy_timeout = 5000` in both repository constructors.
  - `CREATE INDEX IF NOT EXISTS outbox_sent_at ON outbox(sent_at)`.
  - `claimNext` selects the id, then runs `UPDATE … WHERE id = ? AND status = 'pending'` and checks `changes`. If it's 0, it returns `null`.
  - Every method uses `transaction()`, and every state change is guarded by `WHERE status = ?`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit.**
  `git add src && git commit -m "Track outbox sends, retries and stuck rows in SQLite"`

---

### Task 6: The MailSender port and the SMTP adapter

**Files:**
- Create: `src/application/MailSender.ts`
- Create: `src/infrastructure/email/smtpErrors.ts` (pure) and `src/infrastructure/email/SmtpMailSender.ts`
- Test: `src/infrastructure/email/smtpErrors.test.ts`, `src/infrastructure/email/SmtpMailSender.test.ts`
- Modify: `package.json`, via `npm install nodemailer` and `npm install -D @types/nodemailer`.

**Interfaces:**
- Produces:
  ```ts
  // application/MailSender.ts
  /** How a failed send should be treated; the use case decides retries from this alone. */
  export type SmtpFailure = "temporary" | "permanent" | "auth";
  export interface OutgoingMail {
    from: { name: string; address: string }; to: string; subject: string; text: string;
    messageId: string; attachment: { path: string; fileName: string };
  }
  export class MailError extends Error { constructor(readonly kind: SmtpFailure, reason: string) }
  /** Port: delivers one e-mail (spec 010). Failures throw MailError. */
  export interface MailSender { verify(): Promise<void>; send(mail: OutgoingMail): Promise<{ response: string }>; close(): void }
  // infrastructure/email/smtpErrors.ts: nodemailer's codes stay inside the adapter folder
  export function classifySmtpError(code: string | undefined, responseCode: number | undefined): SmtpFailure;
  // infrastructure/email/SmtpMailSender.ts
  export class SmtpMailSender implements MailSender { constructor(transporter: Transporter) }
  export function createSmtpMailSender(smtp: { host: string; port: number; user: string; pass: string }): SmtpMailSender;
  ```
- **The `MailError` reason**, by kind:
  - auth → `The mailbox rejected SMTP_USER or SMTP_PASS. Check them in .env.`
  - permanent → `Rejected by the server (<responseCode>).`
  - temporary → `Temporary failure (<code or responseCode>).`
  
  The server's response text is never included, because some servers echo the login.

- [ ] **Step 1: Install the packages, then write the failing tests**
  - Run: `npm install nodemailer` and `npm install -D @types/nodemailer`.
  - **`smtpErrors.test.ts`, `classifySmtpError`:**
    - `("EAUTH", 535)` and `(undefined, 535)` → `"auth"`;
    - `("EENVELOPE", 550)` → `"permanent"`;
    - `(undefined, 421)`, `("ECONNECTION", undefined)` and `("ETIMEDOUT", undefined)` → `"temporary"`.
  - `builds one plain-text e-mail with the resume`: use `nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" })` and a temp `cv.pdf`. `send(mail)` resolves, and the raw message (from the transport's `info.message`, exposed by the test through a wrapper on the transporter's `sendMail`) contains:
    - `To: jobs@acme.io` exactly once;
    - no `Cc:` and no `Bcc:`;
    - `Message-ID: <m1@example.com>`;
    - `From: Alex Doe <alex@example.com>`;
    - `Content-Type: text/plain`;
    - `filename=cv.pdf` and `application/pdf`.
  - **Error mapping:** use a stub transporter whose `sendMail` rejects with `Object.assign(new Error("x"), { code, responseCode })`.
    - `EAUTH/535` → a `MailError` with kind `auth` and the auth reason;
    - `EENVELOPE/550` → `permanent`, `Rejected by the server (550).`;
    - `ECONNECTION` → `temporary`, `Temporary failure (ECONNECTION).`;
    - the original message text (`"x"` replaced by `"535 auth failed for alex@example.com"`) never appears in the reason.
  - `verify maps an auth failure too`: the stub's `verify` rejects with `EAUTH` → a `MailError` with kind `auth`.
  - `createSmtpMailSender uses TLS on 465 with certificate checks`: inspect `transporter.options`, which should have `secure: true`, `tls.rejectUnauthorized: true`, `host` and `port`, and timeouts set. No connection is opened.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the modules can't be found.

- [ ] **Step 3: Implement**
  - `send` calls `sendMail({ from: { name, address }, to, subject, text, messageId, attachments: [{ filename, path, contentType: "application/pdf" }] })` and returns `{ response: info.response ?? "" }`.
  - `secure` is `port === 465`.
  - `connectionTimeout`, `greetingTimeout` and `socketTimeout` are each `30_000`.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit.**
  `git add src/application/MailSender.ts src/infrastructure/email package.json package-lock.json && git commit -m "Send mail through a port, with a nodemailer SMTP adapter"`

---

### Task 7: The SendOutbox use case

**Files:**
- Create: `src/application/Pacing.ts`, `src/application/SendOutbox.ts`
- Test: `src/application/SendOutbox.test.ts`

**Interfaces:**
- Consumes: Task 4's rules, Task 5's repository methods, Task 6's `MailSender`, `MailError`, `SmtpFailure` and `OutgoingMail`. It does not import `classifySmtpError`.
- Produces:
  ```ts
  // Pacing.ts
  export type Clock = () => Date; export type Sleep = (ms: number) => Promise<void>; export type Random = () => number;
  // SendOutbox.ts
  export interface SendSettings {
    from: { name: string; address: string }; resume: { path: string; fileName: string };
    caps: { daily: number; hourly: number }; delay: { minS: number; maxS: number };
  }
  export interface SendSummary { sent: number; deferred: number; failed: number; stuck: number; stoppedBy: "nothing-due" | "daily-cap" | "hourly-cap" | "auth" }
  export class SendOutbox {
    constructor(deps: { contacts: ContactRepository; sender: MailSender; settings: SendSettings; clock: Clock; sleep: Sleep; random: Random; newId: () => string; logger: Logger });
    execute(): Promise<SendSummary>;
  }
  ```

- [ ] **Step 1: Write the failing tests**
  - **Fakes:**
    - an in-memory repository implementing the Task 5 methods over an array of rows;
    - a fake sender with a queue of outcomes (`"ok"` or a `MailError`), recording mails and `verify` calls;
    - a fake clock, advanced by the fake `sleep`, which records each delay;
    - `random` returning `0.5`;
    - `newId` returning `u1`, `u2` and so on.
  - Tests:
    - `sends every due row, pacing between sends only`: three due rows give three sends, `sleeps = [60000, 60000]`, and `{ sent: 3, deferred: 0, failed: 0, stuck: 0, stoppedBy: "nothing-due" }`. Each mail has the resume attachment, `from`, and `messageId` `<u1@example.com>` and so on.
    - `stops at the hourly cap, counting earlier sends`: with 9 already sent in the last hour and 3 due → one send, `stoppedBy "hourly-cap"`.
    - `stops at the daily cap`: 15 sent in the last 24 h → no sends, `"daily-cap"`, and `verify` is still called.
    - `a temporary failure backs off, the third becomes failed`:
      - one row fails with `temporary` → `deferSend` with `now + 300000` and `deferred: 1`;
      - a row on its 3rd attempt (attempts 2 before the claim) fails → `failSend` and `failed: 1`.
    - `a permanent failure fails at once`: `failSend` on the first attempt.
    - `a login lost mid-run releases the claim and stops`: `ok`, then `auth` → `releaseClaim(2)`, `{ sent: 1, stoppedBy: "auth" }`, no further sends, and an `error` log `"Sending stopped: mailbox login failed"`.
    - `a failed verify stops before any row is touched`: `verify` throws auth → `execute` rejects with the auth reason, and `claimNext` is never called.
    - `stuck rows are reported and left alone`: one `sending` row gives `stuck: 1`, a `warn` with `outboxId` and `"settle with --outbox-resolve"`, and that row is never sent.
    - `a contact moved away is never sent`: a row whose contact is `do_not_contact` gives no sends.
    - `logs carry the domain, never the address`: the info `"E-mail sent"` fields are `{ outboxId: 1, domain: "acme.io", code: "250" }`, and no log field contains `jobs@acme.io`.
    - `an unexpected error releases the claim and rethrows`: the sender throws `new Error("boom")` → `releaseClaim`, and `execute` rejects with `boom`.
    - `the sender is always closed`: `close` is called once in every test above, including the ones that reject.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement `execute`**
  1. Report stuck rows, then `verify`.
  2. Loop:
     - Check the caps with `sentSince(now - 1h)` and `sentSince(now - 24h)`.
     - Call `claimNext(now, messageIdFor(newId(), from.address))`, and stop with `nothing-due` on `null`.
     - Send, then record the outcome.
     - If `countDue(now) > 0` and the caps still allow, sleep `randomDelayMs` and loop.
  3. Close the sender in `finally`, and log `"Sending finished"` with the summary.
  4. `code` is the first three digits of the response.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit.**
  `git add src/application && git commit -m "Send due outbox e-mails with caps, pacing and retries"`

---

### Task 8: Test e-mail and the outbox commands

**Files:**
- Create: `src/application/SendTestEmail.ts`
- Test: `src/application/SendTestEmail.test.ts`
- Modify: `src/cliArgs.ts` (add `--send`, `--outbox`, `--outbox-resolve`, `--test-email`)
- Modify: `src/cliArgs.test.ts` (the unknown-option tests use `--follow-up` instead of `--send`)

**Interfaces:**
- Produces:
  ```ts
  export class SendTestEmail {
    constructor(deps: { sender: MailSender; settings: SendSettings; clock: Clock; newId: () => string; logger: Logger });
    /** Validates the address with Contact.create; sends one fixed message with the resume. Returns the Message-ID. */
    execute(address: string): Promise<string>;
  }
  ```

- [ ] **Step 1: Write the failing tests**
  - `sends one message with the resume to the address`: `" Me@Example.com "` gives one mail, `to: "me@example.com"`, subject `job-scrapper test e-mail`, a body mentioning SPF, DKIM and DMARC and "Show original", and the attachment. It returns `<u1@example.com>`. Both `verify` and `close` are called.
  - `an invalid address is refused before connecting`: `"nope"` rejects with `/Invalid e-mail address/`, and `verify` isn't called.
  - **cliArgs:** `pickCommand(["--send"])` gives `"--send"`, and `pickCommand(["--send", "--outbox"])` gives the one-command error.

- [ ] **Step 2: Run them and confirm they fail.** Run: `npm test`. Expected: FAIL.

- [ ] **Step 3: Implement** `SendTestEmail` and the four flags.

- [ ] **Step 4: Run the tests and confirm they pass.** Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit.**
  `git add src && git commit -m "Add a test e-mail and the send commands to the CLI parser"`

---

### Task 9: Wiring, docs and checks

**Files:**
- Modify: `src/main.ts`, `package.json` (`outreach`), `README.md`, `specs/constitution.md` (rule 7), `specs/README.md`, `specs/010-sending/spec.md` (status), `specs/010-sending/tasks.md`

- [ ] **Step 1: Wire `main.ts`**
  - **`--send`:**
    1. `const config = readSendConfig()` and `const resume = checkResume(config.resumePath)`, both before connecting.
    2. `new SendOutbox({ contacts, sender: createSmtpMailSender(config.smtp), settings: { from: { name: config.fromName, address: config.smtp.user }, resume, caps: config.caps, delay: config.delay }, clock: () => new Date(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)), random: Math.random, newId: randomUUID, logger: new ConsoleLogger("send", logLevel) })`.
    3. Set `process.exitCode = 1` when `stoppedBy === "auth"`.
  - **`--outbox`:** print one line per row from `listOutbox(["pending", "sending", "failed"])`. The columns are `#id`, the status (`sending` shown as `stuck`), attempts, `not_before` (`YYYY-MM-DD HH:MM`), the recipient, the subject cut to 40 characters, and `last_error`. Then `<n> rows.`, or `Nothing waiting in the outbox.`
  - **`--outbox-resolve <id> sent|retry`:** `parseId`, then the outcome must be `sent` or `retry`, else `Usage: npm start -- --outbox-resolve <id> sent|retry`. Call `resolveOutbox`, then print `Outbox row <id>: <outcome>.`
  - **`--test-email <address>`:** a missing address gives `Usage: npm start -- --test-email <address>`. Run `SendTestEmail`, then print `Test e-mail sent to <address> (Message-ID <id>). Open it in Gmail → ⋮ → Show original and check SPF, DKIM and DMARC say PASS.`
  - **`package.json`:** `"outreach": "tsx src/main.ts --prepare && tsx src/main.ts --review && tsx src/main.ts --send"`.

- [ ] **Step 2: Run the tests and the typecheck.** Expected: both PASS.

- [ ] **Step 3: Checks that cost nothing.** Use a database copy in the plan workspace with `DB_PATH` exported, and keep a real `.env` out of the way: check `test -e .env` first and never touch it if it exists.
  - `--contacts` with a `.env` folder. Expected: one `Could not read .env: EISDIR.` line, `exit=1`, no stack.
  - With a temp `.env` holding `LLM_APIKEY=x\njunk`. Expected: `Line 2 is not KEY=value.`, `exit=1`. With only `LLM_APIKEY=x`, the `.env warning` with "Did you mean LLM_API_KEY?" and `--contacts` still lists `61 contacts.` Delete the temp `.env` afterwards.
  - `--send` with no SMTP keys. Expected: `Missing SMTP_USER in .env…`, `exit=1`.
  - `SMTP_USER=a@example.com SMTP_PASS=x MAIL_FROM_NAME=A RESUME_PATH=artifacts/nope.pdf npm start -- --send`. Expected: `Resume not found at artifacts/nope.pdf…`, before any connection.
  - `--outbox` on the copy with one approved row seeded. Expected: one `pending` line.
  - `--outbox-resolve 1 sent` on a pending row. Expected: `Outbox row 1 is not being sent.`, `exit=1`.

- [ ] **Step 4: Real sends: stop and ask the user first.** These need the user's `.env` with the SMTP keys and approval.
  1. `npm start -- --test-email <the user's Gmail>`. The user confirms the three PASS results in "Show original".
  2. Only then, with `SEND_DAILY_CAP=2` on the user's real database, `npm start -- --send`. The user checks both e-mails in the Sent folder, and `--outbox` and `--contacts emailed`.
  
  If either isn't approved, record it as not run.

- [ ] **Step 5: Docs**
  - **README:**
    - a **"Sending"** section: test e-mail first and how to read "Show original"; the warm-up (keep caps low in week one); what `--send` prints; that it exits when done; stuck rows and `--outbox-resolve`; and Task Scheduler for a timetable.
    - a **".env problems"** table: each error and its fix, including the UTF-16 one with the `Set-Content -Encoding utf8` command, and unknown-key warnings.
    - the settings table gains `SEND_DELAY_MIN_S` and `SEND_DELAY_MAX_S`;
    - the commands list, the scripts table (`outreach`) and the structure (`domain/sending.ts`; `application/` `Pacing.ts`, `SendOutbox.ts`, `SendTestEmail.ts`, `MailSender.ts`; `infrastructure/config/envFile.ts`; `infrastructure/email/` `smtpErrors.ts`, `SmtpMailSender.ts`).
  - **Constitution, rule 7**, append: `E-mail is sent at a human pace: one at a time, 30–90 s apart, under daily and hourly caps set in .env. *Added in spec 010: a burst from a new mailbox gets it flagged.*`
  - **Specs:** add the `specs/README.md` row `| 010 | [Email outreach: sending](010-sending/spec.md) | Implemented |`, set the spec status to Implemented, and tick `tasks.md`.

- [ ] **Step 6: Commit.**
  `git add src package.json README.md specs && git commit -m "Add --send, --outbox, --outbox-resolve and --test-email"`
