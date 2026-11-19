# 010 – Sending through the outbox

- **Status:** Implemented
- **Created:** 2026-11-18
- **Design:** phase 3 of [../008-email-outreach/design.md](../008-email-outreach/design.md). Builds on the outbox rows written by [spec 009](../009-ai-drafts/spec.md).

## Intent
Approved e-mails stop in the outbox today. This phase sends them through the user's Hostinger mailbox. Each e-mail goes to one recipient with the resume attached, at a human pace and under daily and hourly caps. A crash or a failed send never loses an e-mail and never sends one twice without the user knowing. The user can check the mailbox's SPF, DKIM and DMARC with one test e-mail before the first real batch.

The phase also adds a guard when the app starts. A `.env` that can't be read, is in the wrong encoding or has broken lines stops the run with one clear message that names the line. Today it either crashes with a stack trace or is half-read without any warning.

## Goals
- `--send` sends every due, approved e-mail, oldest first, one at a time over one SMTP connection, then exits.
- Pacing: a random 30–90 s wait between e-mails. A daily cap and an hourly cap, both set in `.env`.
- **Crash safety.** A message is marked `sending` before it goes out. A row still `sending` when the next run starts is never retried by itself: it is reported, and the user settles it.
- **Failures.** A temporary failure is retried later, three attempts in all. A permanent rejection stops at once. A sign-in failure stops the whole run before any e-mail is touched.
- `--outbox` lists what is waiting, failed or stuck. `--outbox-resolve <id> sent|retry` settles a stuck or failed row.
- `--test-email <address>` sends one e-mail with the resume to the user, to check deliverability and the attachment.
- Every Message-ID is created before sending and stored, so phase 011 can thread follow-ups.
- **`.env` guard.** File-level problems stop every command at start-up with a one-line error and exit code 1. A value with the wrong type stops only the commands that need it. No stack trace unless `LOG_LEVEL=debug`. Secret values never appear in any message.

## Non-goals
- Follow-ups (phase 011). This phase sends only `initial` rows.
- Reading replies from the inbox. The user records replies with `--mark`.
- Send windows by the recipient's time zone, HTML e-mail, tracking, unsubscribe links, bulk-mail services.
- A background service. `--send` runs until nothing is due or a cap is reached, then exits. Windows Task Scheduler can run it on a timetable.

## Anti-goals
- Two copies of the same e-mail reaching a recruiter. That includes two `--send` runs at the same time.
- An e-mail lost without anyone knowing: sent but recorded as not sent, or the other way round.
- A burst of sends that gets the new mailbox flagged.
- Sending to a contact the user has since marked `do_not_contact` or moved back to `drafted`.
- The SMTP password, or any `.env` value, in git, in a log line or in an error message.
- Capture, contacts or `--mark` failing because the SMTP keys are missing. Only `--send` and `--test-email` need them.

## Constraints
- **Existing project rules** apply: layered architecture, `node:test`, strict TypeScript ESM, one command per run, and `main.ts` as the only composition root.
- **Hostinger SMTP.** `smtp.hostinger.com`, port 465 with TLS and certificate checks on. The From address must be the mailbox itself (`SMTP_USER`), so that SPF, DKIM and DMARC pass. The user has already set up the DNS.
- **New mailbox.** It needs warming up: about 10–15 e-mails a day in the first week. The `.env.example` defaults (`SEND_DAILY_CAP=15`, `SEND_HOURLY_CAP=10`) stay low.
- **New dependency.** `nodemailer` (plus `@types/nodemailer` for development), imported only in `infrastructure/email/`.
- **Constitution, rule 7** gains: "E-mail is sent at a human pace with configurable caps." The reason is recorded with it.
- **Current data.** The outbox holds only rows written by phase 009: `kind = 'initial'`, `message_id` empty, status `draft`, `pending` or `cancelled`.
- **Measured `.env` behaviour** with Node's `process.loadEnvFile`:
  - **Silently accepted:**
    - a junk line is ignored;
    - an unclosed quote keeps the quote in the value (`"unclosed`);
    - `SMTP_PORT=abc` is read as text;
    - a UTF-16 file (what Windows PowerShell 5's `>` writes) is read as having no keys at all.
  - **Crash:** a `.env` that is a folder or can't be read throws before the `try` block in `main.ts`, so the user sees a stack trace even for `--contacts`.

## Approaches considered
| Decision | Options | Chosen |
| --- | --- | --- |
| Mail library | nodemailer / hand-written SMTP over `node:tls` | **nodemailer**, as the design decided. It handles TLS, AUTH, MIME and attachments, and testing it doesn't need a server. |
| What counts toward the caps | sent rows in rolling windows / calendar day and clock hour | **Rolling windows** (the last 60 minutes, the last 24 hours) of `sent_at`. My call: a calendar day lets 15 e-mails go at 23:50 and 15 more at 00:10. |
| Retry state | a separate `failed` status that the picker also reads / back to `pending` with a later `not_before` | **Back to `pending` with backoff**, and `failed` only once retries are used up. My call: then the picker reads one status. |
| `--test-email` | an outbox row (needs a nullable `contact_id`) / sent directly | **Sent directly**, not stored. My call: it isn't outreach, and it shouldn't count toward the caps or show up as a contact. It is logged. |
| `.env` guard | trust `loadEnvFile` / check the file's text first, then load it | **Check, then load.** Node keeps loading the file. A small pure checker reads the same text first and rejects what Node would silently accept wrong. |

## How it works

```
--send:
  check config + resume ─► report stuck 'sending' rows ─► verify SMTP login
     │                                                        │ fails → stop, nothing touched
     ▼
  loop: caps ok? ─► claim oldest due pending row (contact still queued)   [1 transaction: sending, attempts+1, message_id]
           │              │ none due → exit
           │              ▼
           │        send (1 recipient, resume attached)
           │          accepted   → row sent + sent_at, contact queued → emailed + event   [1 transaction]
           │          temporary  → row pending, not_before = now + backoff, last_error   (3rd failure → failed)
           │          permanent  → row failed, last_error
           │          login lost → row pending again, stop the run
           ▼
        cap reached → exit        wait random 30–90 s → loop
```

### Domain (pure, unit tested)
Only the sending rules belong here. How settings are stored (`.env`) and how an SMTP library reports errors are infrastructure details, and the domain must not know about them.
- **`backoffDelay(attempt): number | null`.** 5 minutes after the first failure, 30 minutes after the second, and `null` after the third.
- **`capsAllow({ lastHour, lastDay }, caps): boolean`.**
- **`randomDelayMs(minS, maxS, random): number`.** `random` is a `() => number` in `[0, 1)`.
- **`messageIdFor(uuid, fromAddress): string`.** Gives `<uuid@domain-of-from-address>`.

### Application
- **Ports:**
  - **`MailSender`:** `verify(): Promise<void>`, `send(message: OutgoingMail): Promise<{ response: string }>` and `close()`. `OutgoingMail` holds `from` (name and address), `to`, `subject`, `text`, `messageId` and `attachment` (path and file name).
    - A failed send throws `MailError`, which carries `kind: "temporary" | "permanent" | "auth"` and a short `reason`. The reason never contains the password.
  - **`Clock`** (`now()`), **`Sleep`** (`(ms) => Promise<void>`) and **`Random`**, so pacing is tested without waiting.
  - **`ContactRepository`** gains these outbox methods:
    - `findStuck()`;
    - `sentSince(at)`, the count used for the caps;
    - `claimNext(now, messageId)`: one transaction picks the oldest `pending` row with `not_before <= now` whose contact is `queued`, marks it `sending`, adds one to `attempts`, stores the Message-ID if it has none, and returns the row or `null`;
    - `markSent(id, at)`: the row becomes `sent` with `sent_at`, the contact moves `queued → emailed`, and an event `sent #id` is written, in one transaction;
    - `deferSend(id, notBefore, error)`;
    - `failSend(id, error)`;
    - `releaseClaim(id)`: for a lost login, back to `pending` with the attempt not counted;
    - `listOutbox(statuses)`;
    - `resolveOutbox(id, "sent" | "retry", at)`.
- **`SendOutbox(contacts, sender, config, clock, sleep, random, logger)`:** follows the flow above. It returns `{ sent, deferred, failed, stuck, stoppedBy: "nothing-due" | "daily-cap" | "hourly-cap" | "auth" }`.
  - Stuck rows are logged with their ids and the `--outbox-resolve` hint, and left alone.
  - It waits between sends, not after the last one.
  - Before each e-mail it logs `Sending e-mail` with the outbox id, the full recipient address, the subject, the attempt number and the Message-ID; the logs are local and git-ignored (`logs/`). The outcome lines (`E-mail sent`, `deferred`, `failed`) carry the outbox id, the recipient's **domain** and the SMTP response code. The random pause between two e-mails is logged as `Waiting before the next e-mail` with its seconds.
- **`SendTestEmail(sender, config, clock, logger)`:** checks the address with `Contact.create`, then sends a fixed short plain-text message with the resume and a fresh Message-ID.
- **`MarkContact` changes** (in `changeStatus`, in the same transaction):
  - `queued → drafted` turns the contact's `pending` row back into a `draft`, so it shows in `--review` again;
  - `queued → do_not_contact` cancels it.
  
  A row that is `sending` blocks the move with `Contact N has an e-mail being sent; settle it with --outbox-resolve first.`

### Infrastructure
- **`infrastructure/email/SmtpMailSender.ts`:** nodemailer with TLS on 465 and certificate checks on. It sends plain text only, to exactly one recipient, with no CC or BCC. `from` is `"MAIL_FROM_NAME" <SMTP_USER>`. It sets `messageId`, and attaches the resume by path with its file name. Nodemailer errors become `MailError` through `classifySmtpError`.
- **`infrastructure/email/smtpErrors.ts`: `classifySmtpError(code, responseCode): "temporary" | "permanent" | "auth"`.** It is pure and unit tested.
  - `auth`: response code 535 or a nodemailer `EAUTH`.
  - `permanent`: any other 5xx.
  - `temporary`: 4xx, connection, timeout and socket errors.
  
  The three kinds are declared as `SmtpFailure` next to `MailError` in the application port, so the use case can tell them apart without knowing nodemailer.
- **`infrastructure/config/envFile.ts`** is pure and unit tested.
  - **`checkEnvText(text): EnvProblem[]`.** Each `EnvProblem` is `{ line: number; message: string }`. It flags:
    - a byte-order mark from UTF-16 or NUL bytes: `.env is saved as UTF-16. Save it as UTF-8 (in PowerShell: Set-Content -Encoding utf8).` A UTF-8 BOM is accepted;
    - a line that is not blank, a `#` comment, or `KEY=value` with an optional `export`: `Line N is not KEY=value.`;
    - a quoted value whose quote isn't closed on that line: `Line N: the value of KEY has no closing quote.`;
    - a key defined twice: `Line N: KEY is set twice; the last value is used.` This is a warning, not an error, and matches what Node does.
    
    Messages give line numbers and key names, never values.
  - **`unknownKeys(keys, known): string[]`.** A key that isn't one of the app's keys is reported with the closest known key, for example `LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?`, as a warning. Typos otherwise only show up later as "missing".
- **`infrastructure/config/env.ts`:**
  - **`loadEnv(path)`** becomes the guard.
    - It reads the file with `readFileSync`; a read error becomes `Could not read .env: <reason>.`, where the reason is Node's error code, such as `EISDIR` or `EACCES`.
    - It runs `checkEnvText` and throws one `EnvFileError` that lists every problem.
    - Only then does it strip a UTF-8 BOM, parse with `util.parseEnv`, and copy the keys not already set into `process.env`. `process.loadEnvFile` would keep the BOM inside the first key's name and lose that key.
    - Unknown and duplicate keys are logged as warnings, and the run continues.
  - **`readSendConfig(env)`** returns the SMTP settings, from-name, resume path, caps and delays. It throws for a value that is missing or has the wrong type:
    - `SMTP_PORT must be a whole number from 1 to 65535.`
    - `SEND_DELAY_MIN_S must not be greater than SEND_DELAY_MAX_S.`
    - `SMTP_USER must be an e-mail address.`
    
    None of these messages repeats a value.
  - **`checkResume(path)`** requires an existing `.pdf` file under 5 MB. Its errors name the path.
- **Persistence:**
  - A `sent_at` index.
  - `busy_timeout = 5000` on both repositories.
  - Claiming uses `UPDATE … WHERE id = ? AND status = 'pending'` and checks `changes`, so a second `--send` running at the same time can never claim the same row.
- **`main.ts` bootstrap.** `loadEnv`, building the repositories, and every command run inside one `try`.
  - At `info` level, a failure prints one line: `Run failed error="…"`.
  - The stack trace appears only at `debug` level.
  - `unhandledRejection` and `uncaughtException` go through the same path.
  - Exit code 1.

### Files and settings
- **`.env.example`** gains `SEND_DELAY_MIN_S=30` and `SEND_DELAY_MAX_S=90`. `RESUME_PATH` keeps a placeholder; the README says to point it at the real file name.
- **README:**
  - a "Sending" section: test e-mail first, then Gmail "Show original" with three PASS results, the warm-up caps, what `--send` prints, stuck rows and `--outbox-resolve`;
  - the `.env` errors and how to fix each, including the UTF-16 one;
  - the settings table gains the delay keys.

## CLI
```
npm start -- --send                         send what is due (caps, pacing, retries), then exit
npm start -- --outbox                       list pending, sending (stuck) and failed rows
npm start -- --outbox-resolve <id> sent     a stuck row really went out: record it as sent
npm start -- --outbox-resolve <id> retry    a stuck or failed row did not go out: queue it again
npm start -- --test-email <address>         one e-mail with the resume, to check SPF/DKIM/DMARC
npm run outreach                            prepare → review → send
```
`--outbox-resolve … retry` keeps the stored Message-ID, so a copy that did go out shares its id with the retry. A `failed` row gets its attempts reset.

## Changes from the approved design
- **The `message_id` column stays nullable.** Phase 009 rows have no id until they are claimed. The design had it `NOT NULL`.
- **Failures.** Retries go back to `pending` instead of a retried `failed` status. Permanent rejections and sign-in failures are new categories.
- **Follow-up rows are not created at approval.** Phase 011 schedules them from `sent_at` when the first e-mail goes out, because approval happens in phase 009 now.
- **`--test-email` isn't stored in the outbox.**
- **The `.env` guard is new.** The design said "validated at start-up and fails fast". This spec says exactly what that means.

## Testing
- **Domain unit tests:** `backoffDelay`; `capsAllow` at the edges; `randomDelayMs` with a fixed `random`; `messageIdFor`.
- **Pure infrastructure tests:**
  - `checkEnvText`, one case per problem: UTF-16, a NUL byte, a junk line, an unclosed quote, a key set twice. Clean files pass, including comments, `export`, a UTF-8 BOM, and `=` inside a value.
  - `unknownKeys` with a suggestion.
  - Every branch of `classifySmtpError`.
- **Application tests:** `SendOutbox` with a fake `MailSender`, clock, sleep and random. They cover:
  - pacing between sends but not after the last;
  - each cap, counting earlier sends;
  - backoff, then `failed` on the third attempt;
  - a permanent failure;
  - a lost login after one send stops the run and releases the claim;
  - stuck rows reported and skipped;
  - a contact moved to `do_not_contact` is never sent to.
- **Persistence tests:**
  - `claimNext` takes the oldest due row and skips rows whose contact isn't `queued`;
  - two repositories on the same file never claim the same row;
  - `markSent` is one transaction;
  - `resolveOutbox` both ways;
  - `changeStatus` returns a row to draft, cancels it, or is blocked by `sending`;
  - the migration works on a phase 009 database.
- **Infrastructure tests:**
  - `SmtpMailSender` with nodemailer's `streamTransport` and the raw message checked: one `To:`, no `Cc`/`Bcc`, `Message-ID`, the From header, a plain-text part and the PDF attachment named after the file. The error mapping is checked too.
  - `loadEnv` on a folder, a UTF-16 file and a broken file: none gives a stack trace or shows a value. `readSendConfig` for each typed key.
- **Free checks on a copy of the database:**
  - `--contacts` with a `.env` that is a folder gives one line and exit code 1;
  - `--send` without SMTP keys names the first missing one;
  - `--outbox` lists the approved rows.
- **Manual, with the user's approval and the real mailbox only:**
  - `--test-email` to the user's Gmail, then "Show original": SPF, DKIM and DMARC all PASS.
  - Then the first real `--send`, with the cap set to 2.

## Left to the builder
- The exact wording of the test e-mail and of the `--outbox` table.
- How "closest known key" is measured, as long as `LLM_APIKEY` suggests `LLM_API_KEY` and an unrelated key suggests nothing.
- The nodemailer connection and socket timeouts, within 10–60 s.
