# 008 – Email outreach: system design

- **Status:** Draft (waiting for approval)
- **Created:** 2026-11-18

This document covers the whole outreach feature. Once it is approved, it is split into the four phases below. Each phase gets its own `spec.md`, `plan.md` and `tasks.md`.

## Intent
Turn the saved job offers into interviews. For each offer that lists an e-mail address, send the person behind it one short e-mail written for that role, with the resume attached. Then follow up until they answer. The tool also records how each contact is going, so nothing is forgotten and nobody is e-mailed twice for the same thing.

## Goals
- One personalised e-mail per contact, sent from the user's own domain mailbox through Hostinger SMTP, one recipient per e-mail (no CC or BCC).
- Every e-mail goes through an **outbox** table and a worker sends it. A crash or a failed send never loses an e-mail or sends it twice without anyone noticing.
- Up to two follow-ups in the same thread, stopped as soon as the contact replies.
- The status of each contact can be seen and changed, for example from e-mailed to replied, interview or do-not-contact.

## Non-goals
- LinkedIn messages. The 29 offers without an e-mail address are only listed.
- Detecting replies automatically. The user marks replies for now; IMAP is a possible later step.
- An AI-written e-mail body. Templates come first. An AI composer can be added later behind the same port, once the cloud-vs-local decision is made.
- Bulk-mail services (SendGrid and the like), tracking pixels, link shorteners, a web UI.

## Anti-goals (failure even if it "works")
- E-mailing someone after they said no, or e-mailing the same address twice for the same thread.
- Sending an e-mail the user never read.
- A burst of sends that gets the domain or mailbox flagged.
- Sending SMTP credentials or scraped data off the machine, or committing them to git.

## Constraints
- **Existing project.** TypeScript ESM, `node:sqlite` with `data/posts.db`, the layered architecture, and the constitution.
- **Hostinger SMTP.** `smtp.hostinger.com`, port 465 with TLS. The From address must be the Hostinger mailbox so that SPF, DKIM and DMARC pass. The DNS is already set up. Hostinger caps how many e-mails a plan can send per hour and per day, and both caps are configurable here.
- **New mailbox.** It needs warming up: about 10–15 e-mails a day in the first week.
- **Data available today.** 62 of the 91 saved offers contain an e-mail address in the post text. Nothing extracts it yet.
- **Constitution changes needed:**
  - **Rule 5.** Today it says "never stores credentials". It becomes: browser sign-in stays manual; the SMTP password lives only in a git-ignored `.env` and is never logged.
  - **Rule 7.** It gains: e-mail is sent at a human pace with configurable caps.

## Approaches considered
| | Approach | Trade-off | Decision |
|---|---|---|---|
| A | Drafts only: the app prepares e-mails and the user sends each one by hand | Safest, but follow-ups are manual and easy to forget | Rejected |
| B | Review, then paced sending through an outbox with automatic follow-ups | The user stays in control, and timing and follow-ups are automated. More to build. | **Chosen** |
| C | Fully automatic, from capture straight to send | Fastest, but one wrong classification or template mistake reaches a recruiter | Rejected (anti-goal) |

**Decided by the user:** a single SMTP server (Hostinger), one direct e-mail per recipient with no CC or BCC, a delay between sends, and the outbox pattern.

**My calls:**
- **Every first e-mail is reviewed before it enters the outbox.** The job-offer rule was tuned on the same posts it is measured on, so it will misfire sometimes. A bad e-mail to a recruiter costs more than a few minutes of review.
- **Approving a first e-mail also approves its follow-ups.** The follow-up text is a fixed short template, so there is nothing new to read.
- **The send delay is 30–90 s, randomised, instead of ~1 s.** At 1 s, all 62 e-mails leave within a minute, which looks like bulk mail. The worker waits anyway, so the slower pace costs nothing.

## Overview

```
 posts (job offers)
      │  prepare  (extract address, dedupe, compose from template)
      ▼
 contacts ──── drafts ──review (approve / edit / skip)──► outbox (pending)
    ▲                                                       │ send worker
    │                                                       ▼
    │                                             SMTP (Hostinger) ──► recruiter
    │  status + events  ◄── sent / failed ─────────────────┘
    │
    └── mark (replied / interview / rejected / do-not-contact)
           cancels pending follow-ups in the same transaction
```

## Phases (each one is useful on its own)
1. **008 Contacts.** Extract the address and author first name, create one contact per address, track status and history, and add `--contacts` and `--mark`. This replaces the "follow-up control field" idea.
2. **009 Drafts and review.** Templates, composing each draft, and the interactive `--review`. An approved e-mail goes into the outbox.
3. **010 Send worker.** SMTP adapter, `--send`, caps, pacing, retries, crash safety and `--test-email`.
4. **011 Follow-ups.** Schedule follow-ups 1 and 2, thread them by Message-ID, and cancel them when the contact replies.

## Domain (pure, unit tested)
- **`extractEmails(body)`:** returns every address in the NFKC-normalised text, lowercased and de-duplicated, without `noreply`/`no-reply` addresses. A contact uses the first one; the user can change it in review.
- **`Contact`:** holds the e-mail address (validated when created), name and the post ids it came from. Its status moves through a fixed set of transitions, and an invalid move throws:
  ```
  new ─► drafted ─► queued ─► emailed ─► replied ─► interview
                    │           │          │
                    ▼           ▼          ▼
                 skipped    (no reply)   rejected
  any ─► do_not_contact   (final, never e-mailed again)
  emailed/replied/interview/rejected ─► closed
  ```
  `queued ─► drafted` is allowed for an e-mail cancelled before it is sent. The full table is in [spec.md](spec.md#status-transitions). Phase 008 added `new → emailed`, `emailed → interview` and `interview → rejected`.
- **`composeMessage(template, fields)`:** fills placeholders (`{{firstName}}`, `{{role}}`, `{{postUrl}}`, `{{signature}}`) and fails if a placeholder has no value. `role` comes from a best-effort heuristic: the value after `role:`/`position:`/`job title:`, otherwise the first line of the post, cut to 80 characters. The user fixes it in review.
- **`followUpSchedule(sentAt, step)`:** follow-up 1 is due 5 days after the first e-mail, follow-up 2 12 days after. Both values are configurable.

## Data model (new tables in `data/posts.db`)
```sql
contacts (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,          -- one thread per address
  name TEXT,
  status TEXT NOT NULL,                -- see transitions above
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)
contact_posts (contact_id, post_id, PRIMARY KEY (contact_id, post_id))
contact_events (                       -- append-only history
  id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL,
  from_status TEXT, to_status TEXT NOT NULL, note TEXT, at TEXT NOT NULL
)
outbox (
  id INTEGER PRIMARY KEY,
  contact_id INTEGER NOT NULL,
  kind TEXT NOT NULL,                  -- initial | follow_up_1 | follow_up_2 | test
  to_address TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  attachment_path TEXT,
  message_id TEXT NOT NULL UNIQUE,     -- generated BEFORE sending: <uuid@your-domain>
  in_reply_to TEXT,                    -- message_id of the first e-mail, for follow-ups
  not_before TEXT NOT NULL,            -- earliest send time
  status TEXT NOT NULL,                -- draft | pending | sending | sent | failed | cancelled
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TEXT
)
```
- A draft is an outbox row with status `draft`. Approving it is one transaction: the row becomes `pending`, the contact becomes `queued`, and an event is written. The follow-up rows are created at the same moment with their own `not_before` dates. This is the outbox pattern: the state change and the "message to send" are written together, or not at all.
- **Dedupe.** The address is unique. A new post from a known address is linked to the existing contact through `contact_posts`, and no new e-mail is drafted. Two recruiters posting the same role (as with posts #8, #62 and #65) are different addresses, so the user decides in review.

## Application (use cases and ports)
- **Ports:**
  - **`ContactRepository`:** contacts, events and outbox rows. It is a single SQLite implementation because the transactions span all three tables.
  - **`MailSender`:** `send(message): Promise<{ accepted: boolean; response: string }>`.
  - **`Clock` and `Sleep`:** so pacing and scheduling can be tested without waiting.
- **`PrepareDrafts`:** for each job offer with an address and no contact yet, create the contact and a draft from the initial template.
- **`ReviewDrafts`:** used by an interactive prompt. For each draft it shows the recipient, subject, body and source post. The user chooses `[a]pprove / [e]dit / [s]kip / [n]ever / [q]uit`:
  - `e` opens the text in `$EDITOR` and falls back to notepad.
  - `n` marks the contact `do_not_contact`.
- **`SendOutbox`:** one worker loop, one SMTP connection, one e-mail at a time:
  1. Pick the oldest `pending` row whose `not_before` has passed and whose contact is still active. Stop if the daily or hourly cap has been reached.
  2. Mark the row `sending` and increase `attempts` (commit), then send.
  3. **Accepted:** mark the row `sent` and record `sent_at`. For an initial e-mail, move the contact to `emailed`.
  4. **Failed:** mark the row `failed` and set `not_before` with backoff (5 min, 30 min, 2 h). After 3 attempts it stays `failed` for the user to look at.
  5. Wait a random 30–90 s, then go to step 1.
  - **Crash safety.** At start-up, a row still marked `sending` is never retried automatically. It is reported, and the user resolves it with `--outbox-resolve <id> sent|retry`. Duplicates are therefore impossible, and losses are visible.
  - The worker runs until there is nothing left to send or a cap is reached, then exits. It is not a background service. To run it on a schedule, use Windows Task Scheduler.
- **`MarkContact`:** changes the status and writes an event. Moving to `replied`, `rejected`, `interview`, `closed` or `do_not_contact` also cancels the contact's pending follow-ups in the same transaction.

## Infrastructure
- **`infrastructure/email/SmtpMailSender.ts`:** built on nodemailer, the one new dependency.
  - Connection: TLS on port 465, certificate checks on.
  - Each e-mail sets `messageId`, plus `inReplyTo`/`references` for a follow-up.
  - Plain-text body only, and the resume attached as a PDF.
  - The password is never logged; the logger receives only the recipient domain, the outbox id and the SMTP response code.
- **`infrastructure/persistence/`:** new tables and migrations alongside `SqlitePostRepository`.
- **Configuration.** Read with Node's built-in `process.loadEnvFile()`, so no dotenv package. It is validated at start-up and the app fails fast with a clear error. Settings in `.env` (git-ignored, with a committed `.env.example`):
  ```
  SMTP_HOST=smtp.hostinger.com   SMTP_PORT=465
  SMTP_USER=you@yourdomain       SMTP_PASS=…
  MAIL_FROM_NAME="Your Name"     RESUME_PATH=artifacts/Resume_Cesar_SoftwareEngineer_2026.pdf
  SEND_DAILY_CAP=15              SEND_HOURLY_CAP=10
  SEND_DELAY_MIN_S=30            SEND_DELAY_MAX_S=90
  FOLLOW_UP_1_DAYS=5             FOLLOW_UP_2_DAYS=12
  ```
- **Templates.** Kept in `data/templates/initial.txt`, `follow-up-1.txt` and `follow-up-2.txt`. They are git-ignored because they contain the user's details. The first line is `Subject: …`. A sample is committed under `templates.example/`.

## CLI
```
npm start -- --contacts [--status emailed]     list contacts and their status
npm start -- --prepare                          create drafts for new offers with an address
npm start -- --review                           approve / edit / skip drafts
npm start -- --send                             send what is due (respects caps and pacing)
npm start -- --mark <contactId> <status> ["note"]
npm start -- --outbox                           list outbox rows that are pending, failed or stuck sending
npm start -- --outbox-resolve <id> sent|retry
npm start -- --test-email <address>             one e-mail to yourself to check SPF/DKIM/DMARC
npm run outreach                                chains the steps: sync → prepare → review → send
```
Each run does one command, and two command flags stop the run with an error. The database is the only thing the commands share, so each one can run on its own. `npm run outreach` chains them with `&&` and stops at the first failure. It grows phase by phase, starting with sync plus the list of `new` contacts.

## Testing
- **Unit tests (domain):** address extraction, contact transitions, template filling and missing placeholders, follow-up dates.
- **Application tests:** `SendOutbox` with an in-memory `MailSender`, a fake clock and an instant sleep. They cover caps, backoff, the stuck-`sending` rule and cancelling follow-ups.
- **Persistence tests:** the approval transaction, and that a crash between the two writes leaves no half-approved state.
- **Manual check:** `--test-email` to a Gmail address, then "Show original" must show SPF, DKIM and DMARC as PASS before the first real batch.

## Left to the builder
- The exact wording of the review prompt and the `--contacts` table layout.
- The regex for e-mail extraction, as long as it is tested against the stored posts.
- How migrations are ordered inside the SQLite adapter.

## Open questions
- None blocking. Possible later work: IMAP reply detection, saving sent e-mails to the mailbox's Sent folder, and an AI composer behind `composeMessage`.
