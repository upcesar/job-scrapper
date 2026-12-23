# job-scrapper

A small TypeScript tool that opens a LinkedIn **content (posts) search** for a set of keywords in a headless Chromium browser driven by [Playwright](https://playwright.dev). It scrolls through the results, extracts each post (author, headline, text, date, counts, links) and saves the new **remote job offers** to a local SQLite database, discarding duplicates, posts that aren't job offers and offers that aren't remote.

## Quick start

Requirements: Node.js (with ESM support) and pnpm. The database layer is [Prisma ORM](https://www.prisma.io) on SQLite; `pnpm install` generates the client (`postinstall`) and the app creates and migrates `data/posts.db` itself the first time it opens it.

```bash
pnpm install
pnpm exec playwright install chromium  # one-time browser download
pnpm start                        # searches for ".NET contracts"
pnpm start "react remote"         # custom keywords
pnpm start --saved-data           # list every saved job offer (no browser)
pnpm start --headed               # visible window, needed to sign in
pnpm start --remove-duplicates    # delete stored copies of the same post, keeping the earliest
pnpm start --remove-non-job-offers  # delete stored posts the job-offer rule rejects
pnpm start --reclassify           # re-apply the job-offer rule to the stored flags
pnpm start --constraints          # the phrases that mark a post as not remote
pnpm start --constraint-add "<phrase>"       # block posts that hold this phrase
pnpm start --constraint-set <id> on|off      # turn one on or off
pnpm start --sync-contacts        # one contact per e-mail address in the saved offers
pnpm start --contacts [status]    # list contacts, optionally only one status
pnpm start --contact <id|email>   # one contact, by id or e-mail: its posts and status history
pnpm start --contact <id|email> --posts   # that contact's posts as a table (post id, date, first words)
pnpm start --post <id>            # one post in detail: author, date, contacts and the full text
pnpm start --mark <id|email> <status> ["note"]  # change a contact's status
pnpm start --test-llm             # send the AI a greeting, to check the LLM settings (costs a fraction of a cent)
pnpm start --prepare              # sync contacts, draft new e-mails and refresh unsent drafts (needs .env)
pnpm start --review               # approve / edit / skip / never / quit each draft
pnpm start --approve-all          # approve every draft as written; drafts with warnings stay for --review
pnpm start --test-email <address>  # one test e-mail to yourself, to check SPF, DKIM and DMARC
pnpm start --send                 # send the approved e-mails, paced and capped (see Sending)
pnpm start --outbox               # what is waiting, stuck or failed
pnpm start --outbox-resolve <id> sent|retry  # settle a stuck or failed e-mail
pnpm start --sent [--success|--failed]  # e-mails sent and failed, or only one kind
pnpm outreach                     # prepare, review, then send
pnpm start -- --direct-link "<post link>"  # take one post from its link to a sent CV (see One post from its link)
pnpm start --help                 # list every command (also -h or ?)
```

Each run does **one** command. Passing two (e.g. `--sync-contacts --contacts`), or a flag the app doesn't know (a typo, or one from a later phase such as `--follow-up`), stops with an error before anything happens; run them one after another, or use `pnpm outreach`.

**First run:** sign in with `pnpm start --headed`. Log in in the opened window; the script waits and continues once you reach the search results. The session is saved in `.browser-profile/`, so later headless runs stay signed in. A headless run that hits the login wall stops with an error telling you to do this.

Each run scrolls up to 10 times (about 2.5 s apart), logs how many posts were found, discarded as not job offers or not remote, saved and skipped as duplicates, then closes the browser. Posts are stored in `data/posts.db`.

A post counts as a duplicate, and is not stored, when it has the same LinkedIn id as a stored post, the same opening text, or at least 80% of its wording in common with one (reworded reposts and reshares). See [spec 005](specs/005-near-duplicates/spec.md).

## Job offers

Many captured posts aren't job offers (legal articles about contracts, vendor pitches, career advice). A keyword rule in `src/domain/` ([spec 006](specs/006-classify-job-offers/spec.md)) checks each post, and **only job offers are saved** ([spec 007](specs/007-store-only-job-offers/spec.md)). The rule looks for six kinds of signal: `hiring`, `contract` (C2C, W2, freelance, IR35…), `work_mode`, `skills`, `email` and `salary`.

A post is a job offer when it has a hiring or contract signal, at least two signals besides salary, and none of the exclusion phrases. The signals are stored with each post:

```sql
SELECT id, author_name, job_signals FROM posts;
```

**Discarded posts are never stored.** A real offer the rule wrongly rejects is lost without a trace in the database. To spot one, read the log: every discarded post is logged at the default level with its author, date and first four words.

After changing the dictionary in `src/domain/jobOfferRules.ts`:

1. Run `pnpm check:classifier data/labelled-posts.db` to compare the rule with your hand labels in `data/labels.json` (`{ "jobOffer": [ids], "notJobOffer": [ids] }`, local only). It lists every false positive and missed offer. Use the labelled snapshot, because the live database no longer holds the rejected posts, so it can't show missed offers.
2. Run `pnpm sql sql/job-offers.sql data/labelled-posts.db`. This is the verification query: the same rule written in plain SQL, kept as an independent reference. It should still return the 91 labelled offers. If you changed the rule on purpose, update the query to match.
3. Run `pnpm start --reclassify` to update the stored signals, and `pnpm start --remove-non-job-offers` to delete posts the new rule rejects.

## Remote only

Only offers that can be done fully remotely are captured and e-mailed ([spec 017](specs/017-remote-only-tailored-drafts/spec.md)). A job offer counts as remote when:

- its text, hashtags aside, says so: remote, remotely, work from home, WFH, home office, or the Portuguese and Spanish words (remoto, remota, teletrabalho, teletrabajo). A remote *interview* doesn't count;
- and it holds none of the active **blocking phrases**, such as `90% remote`, `occasional on-site` or `days remote`.

So "remote or hybrid" counts, while on-site, hybrid-only, mostly remote and silent posts don't. A remote role limited to another country (for example "Remote – India") still counts; block it with a phrase if you want to.

Capture doesn't save the others and logs `Post discarded: not remote` with the reason. Stored posts are never deleted for this; `--prepare` just doesn't write to them.

### Blocking phrases

The phrases live in the `constraints` table. Some come with the app (`seed`), you can add your own (`user`), and the AI adds them as it goes (`ai`): while drafting it checks each post, and when one isn't remote it writes no e-mail and records the words that show it.

```bash
pnpm start --constraints                      # id, on/off, source, source post, date, phrase, note
pnpm start --constraint-add "client site only"
pnpm start --constraint-set 16 off            # or on
```

An AI phrase is switched on at once only if it is copied from the post, has 2 to 8 words and at most 60 characters, holds no e-mail address, isn't part of a remote statement (such as "fully remote"), appears in no post the AI judged remote, doesn't start with "location", and, when it names remote or hybrid work, also rules it out ("not a remote position", "40% remote"). Otherwise it is stored **off**, with the reason, for you to look at.

Check the list from time to time, because capture never stores the posts a phrase blocks. Turning a wrong phrase off lets the stored posts it blocked be judged again; a post capture already discarded comes back only if a later capture finds it. A phrase you turned off is never switched back on by the AI.

## Contacts

E-mail outreach is being built in phases ([design](specs/008-email-outreach/design.md)). The first phase ([spec 008](specs/008-email-outreach/spec.md)) turns the saved offers into **contacts**: one per e-mail address found in the post text, named after the post's author. A later post with a known address is linked to the existing contact, never turned into a second one.

- `--sync-contacts` creates the missing contacts and logs the totals. Running it again changes nothing.
- `--contacts [status]` lists them; `--contact <id|email>` shows one, found by id or by e-mail address (any letter case), with its posts and every status change. Add `--posts` to print instead the contact line and a table with each post's id, date and first five words (`No post found` when it has none, and `Contact not found.` when the id or address matches nobody).
- `--mark <id|email> <status> ["note"]` records what happened, e.g. `--mark 12 replied "call on Friday"` or `--mark anna@acme.io replied "call on Friday"`. Only the moves in the [status table](specs/008-email-outreach/spec.md#status-transitions) are allowed; `do_not_contact` is final.
- `pnpm outreach` chains the steps and stops at the first failure: `--prepare` (which syncs first), `--review`, then `--send`.

On the current data, 62 of the 91 saved offers contain an address (exactly the posts with the `email` signal), giving 61 contacts, since one recruiter posted twice. The other 29 offers have no address and are only reachable on LinkedIn.

## Settings (.env)

Drafting needs an AI API key, and sending needs the mailbox password. Both live in a file named `.env` in the project folder. It is **git-ignored: never commit it or paste it anywhere.** Capture, contacts and `--mark` work without it.

1. Copy the example:

   ```powershell
   Copy-Item .env.example .env     # PowerShell
   ```

   ```bash
   cp .env.example .env            # bash
   ```

2. Fill in the values:

   | Key | What to put | Needed by |
   | --- | --- | --- |
   | `LLM_PROVIDER` | `anthropic` (the only adapter so far) | `--prepare` |
   | `LLM_MODEL` | `claude-haiku-5-5` (cheap and good enough for short e-mails) | `--prepare` |
   | `LLM_API_KEY` | A key from the [Anthropic Console](https://console.anthropic.com) → API keys | `--prepare` |
   | `SMTP_HOST`, `SMTP_PORT` | Optional: default `smtp.hostinger.com`, `465` (TLS) | `--send`, `--test-email` |
   | `SMTP_USER`, `SMTP_PASS` | Your Hostinger mailbox address and password. It is also the From address, so SPF, DKIM and DMARC pass | `--send`, `--test-email` |
   | `MAIL_FROM_NAME` | The name shown next to the address | `--send`, `--test-email` |
   | `RESUME_PATH` | Your resume PDF (at most 5 MB), e.g. `artifacts/resume.pdf`. The AI takes every fact about you from it, and it is attached to every e-mail | `--prepare`, `--send`, `--test-email` |
   | `SEND_DAILY_CAP`, `SEND_HOURLY_CAP` | Optional: e-mails per rolling 24 h and per rolling hour, default `15` and `10` (start low while the mailbox warms up) | `--send` |
   | `SAME_COMPANY_DAYS` | Optional: days a company is left alone after an e-mail, default `30`; `0` turns the company check off. The same mailbox is never written to twice | `--prepare` |
   | `SEND_DELAY_MIN_S`, `SEND_DELAY_MAX_S` | Optional: seconds between two e-mails, picked at random in this range, default `30` and `90` | `--send` |
   | `DB_PATH` | Optional: another database file, e.g. a copy for testing | all commands |

3. Check it: `pnpm start --prepare` reports the first missing key by name (`Missing LLM_API_KEY in .env…`), never its value. A wrong key gives `The AI provider rejected LLM_API_KEY. Check it in .env.`

Values already set in the environment win over the file. If a key leaks, revoke it in the Anthropic Console (or change the mailbox password in hPanel) and put the new one in `.env`.

### .env problems

Every command checks `.env` before doing anything. A problem stops the run with one line and exit code 1, naming the line and key, never the value.

| Message | Fix |
| --- | --- |
| `.env is saved as UTF-16…` | Windows tools sometimes save that way. Re-save it as UTF-8, e.g. `Get-Content .env \| Set-Content -Encoding utf8 .env.new; Move-Item -Force .env.new .env` in PowerShell, or pick UTF-8 in Notepad's Save As |
| `Line N is not KEY=value.` | A stray word, a missing `=`, or a key with a space or starting with a digit. Fix or delete that line; comments start with `#` |
| `Line N: the value of KEY has no closing quote.` | Add the closing `"`, `'` or `` ` `` |
| `Could not read .env: EISDIR.` (or another code) | `.env` is a folder, or locked. It must be a plain file |
| `Missing SMTP_PASS in .env…` | The command needs that key; see the table above |
| `SMTP_PORT must be a whole number…`, `SEND_DAILY_CAP must be…` | Use a plain number, e.g. `465`, `15` |

Three things are only warnings, and the run goes on: a `#` inside an unquoted value (`the value of SMTP_PASS contains #; everything from it on is ignored`; Node reads the rest as a comment, so put the value in quotes: `SMTP_PASS="Xy7#k2"`), a key set twice (`KEY is set twice; the last value is used.`) and an unknown key (`LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?`), which usually means a typo that would otherwise show up later as "missing".

## Profile

The AI takes the facts about you from your resume (`RESUME_PATH`) and uses `data/profile.md` as your short summary of it (if the two disagree, the resume wins). The profile (git-ignored, like the rest of `data/`) also holds your location and signature. Copy the sample and replace its fictional person with yourself:

```powershell
Copy-Item profile.example.md data/profile.md     # PowerShell
```

```bash
cp profile.example.md data/profile.md            # bash
```

Keep the five headings: `## Skills`, `## Experience`, `## Problems I solve`, `## Location` (with `City:`, `Country:` and `Time zone:` lines) and `## Signature`. Only these facts are used, so anything you leave out is never claimed. The city and country are mentioned only when a post asks about time zones or working hours. The signature is added to every e-mail exactly as written. Rates, visas and your address are never mentioned.

## Drafts and review

`pnpm start --prepare` syncs the contacts, then sends a remote offer's post (its text and author name) together with your profile and resume PDF to the AI and saves the reply as a draft. The recruiter's e-mail address is never sent. The AI first judges whether the role is fully remote, lists the post's key needs and the resume work that answers them, and then writes.

It handles two groups:

- **Unsent drafts**, first. A draft is written again only when something it was written from changed: the post, the writing instructions, your profile, resume or signature (changing the AI model alone doesn't count). Otherwise it is kept, at no cost. A draft whose contact no longer has a qualifying post is cancelled, and the contact goes back to `new`.
- **New contacts.** The checks in [spec 015](specs/015-no-repeat-outreach/spec.md) still skip a mailbox or company already written to.

A post reaches the AI only if it is a job offer, passes the [remote rule](#remote-only) and wasn't judged not remote before. Approved e-mails are never rewritten. Each draft:

- says, in one sentence of its own words, that you have been working 100% remotely and successfully with a client, based on your resume;
- should claim only what the post and your resume say. No check in code can tell, so read each draft in `--review`;
- is written in the post's language (English, Portuguese or Spanish, detected when the post was saved; unclear posts count as English);
- is checked for anything that reads as machine-written or breaks a rule: emojis, dashes, curly quotes, Markdown, `[placeholders]`, stock phrases, pay or visa talk, the city when the post doesn't care about time zones, a body outside 60–150 words or a subject over 60 characters. A draft that fails gets one retry with the problems listed; if it still fails, it is kept with **warnings** for you to fix in review;
- costs a fraction of a cent with Claude Haiku (the totals are logged as `inputTokens` and `outputTokens`).

The `Drafts prepared` line counts: `drafted`, `rewritten`, `cancelled`, `unchanged` (kept without a call), `withWarnings`, `withoutPost`, `skippedRepeat`, `blockedByRule` (posts not sent to the AI), `notRemote` (rejected by the AI), `phrasesAdded` and the tokens.

An AI error (no credit, a refusal, a network problem) stops the run; what is already written is kept, drafts not yet rewritten keep their old text, and running `--prepare` again continues with the rest.

`pnpm start --review` shows each draft and asks what to do with it. The screen has the address, name and language, then each post's link (or id) with its full text, a separation line, and the warnings, subject and body ([spec 016](specs/016-review-post-description/spec.md)):

| Key | Does |
| --- | --- |
| `a` | approve: the e-mail goes into the outbox, ready for `--send` |
| `e` | edit in `$EDITOR` (Notepad on Windows); you can change `To:`, `Subject:` and the body. Press Enter in the terminal when the file is saved |
| `s` | skip this contact |
| `n` | never contact this address |
| `q` | stop; the remaining drafts wait for the next review |

If an edited address belongs to another contact, or isn't valid, the approval is refused with the reason and you are asked again. Review never sends anything; `--send` does ([spec 010](specs/010-sending/spec.md)).

## Sending

**Test first.** Before the first real batch, send yourself one e-mail:

```powershell
pnpm start --test-email you@gmail.com
```

It goes through the same mailbox, with the resume attached, but is not stored in the outbox. Open it in Gmail → ⋮ → **Show original** and check that SPF, DKIM and DMARC all say **PASS**. If one doesn't, fix the mailbox's DNS records in hPanel before sending to anyone; otherwise your e-mails land in spam.

**Send.** `pnpm start --send` logs in, then sends the approved e-mails one at a time, oldest first: one recipient each (no Cc, no Bcc), plain text, with the resume. It waits a random 30–90 seconds between two e-mails and stops at the caps, counted over the last hour and the last 24 hours, including earlier runs. Before each e-mail it logs a `Sending e-mail` line (outbox id, full address, subject, attempt, Message-ID), then one line with the outcome (outbox id, recipient domain, server code), and the seconds it waits before the next one; at the end it prints a summary and **exits**; run it again later for the rest.

```
INFO  [send] E-mail sent outboxId=4 domain=acme.io code=250
INFO  [send] Sending finished sent=10 deferred=0 failed=0 stuck=0 stoppedBy=hourly-cap
```

- **Warm-up.** A new mailbox that suddenly sends many e-mails gets flagged. In the first week keep `SEND_DAILY_CAP` around 5–10, then raise it slowly.
- **Failures.** A temporary failure (a 4xx reply, a timeout) is retried after 5 minutes, then 30; the third becomes `failed`. A permanent one (5xx, e.g. no such address) is `failed` at once. A rejected login stops the run with exit code 1 and changes nothing.
- **Stuck e-mails.** If a run is killed mid-send, the e-mail is left `stuck`: it may or may not have gone out. `--send` reports it and leaves it alone. Look in the log of that run (`logs/<date>.txt`): an `E-mail sent outboxId=<id>` line means the server accepted it, so run `--outbox-resolve <id> sent`; no such line means it never went out, so `--outbox-resolve <id> retry` sends it again. (Mail sent over SMTP usually does not appear in the webmail's Sent folder, so don't rely on that.) When in doubt, choose `sent`: a missing e-mail can be resent, a duplicate can't be taken back. `retry` also re-queues a `failed` e-mail.
- **Changing your mind.** `--mark <id> drafted` on a queued contact puts its e-mail back into review; any other move (e.g. `do_not_contact`) cancels it. An e-mail being sent can't be moved until it is settled.
- `--outbox` lists what is waiting (`pending`), `stuck` and `failed`, with the attempts and the last error.
- `--sent` lists the e-mails sent and failed, oldest first, then the totals; `--sent --success` or `--sent --failed` lists one kind only. Each line has the e-mail id, the time (UTC), the contact id, `success` or `failed`, the address and the subject, plus the last error when it failed. A failed line's time is when the e-mail was last due, because the failure time is not stored. `success` means the mail server accepted it: an e-mail that bounces afterwards still shows as `success` ([spec 018](specs/018-sent-emails/spec.md)).

**On a timetable.** To send a batch every morning on Windows, create a Task Scheduler task that runs `pnpm start --send` in the project folder (Action: Start a program, `pnpm.exe` (its full path from `where pnpm`), arguments `start --send`, Start in: the project path). The caps still apply, so a task that runs more often than needed sends nothing extra.

## One post from its link

`pnpm start -- --direct-link "<post link>"` takes a post you found yourself through the whole flow, with no search: it reads the post, saves it, has the AI draft the e-mail, shows you the review screen and, once you approve, sends that one e-mail with your resume. It needs the same `.env` settings as `--prepare` and `--send`. Keep the quotes; add `--headed` to sign in.

The link is a post's address (`/feed/update/…` or `/posts/…`) or the `lnkd.in/p/…` short link LinkedIn gives when you share it. Only this post's contact is drafted, shown and sent; other drafts and waiting e-mails are left alone.

The same rules as everywhere apply: the run stops, saying why, when the post is not a job offer, is not remote, has no e-mail address, or its address or company was already written to. Running the same link again continues where you left off (it shows the draft again, or sends the approved e-mail that is waiting) and never writes a second e-mail.

## Logging

Every step is logged to **stderr** as one line: time, level, scope and `key=value` fields. Program output, such as the `--saved-data` listing, stays on stdout, so `pnpm start --saved-data > posts.txt` writes only posts.

```
2026-11-17T21:19:29.384Z INFO  [linkedin] Collected posts boxes=18 posts=18 skippedWithoutText=0
2026-11-17T23:14:35.901Z INFO  [main] Capture finished found=72 notJobOffers=38 saved=0 duplicates=34 durationMs=30998
```

Set `LOG_LEVEL` to `debug`, `info` (default), `warn` or `error`. The default level already logs every post read during capture (saved, duplicate, `Post discarded: not a job offer` or `Post discarded: not remote`) with only its owner, date and first four words and, in `--prepare`, a `Drafting e-mail` line before each AI call and a `Draft written` or `Draft rewritten` line after it (subject, tokens, whether it needed a second try), plus `Post not sent to the AI`, `Post judged not remote`, `Phrase added` and `Draft cancelled`. `debug` adds per-scroll counts, unchanged drafts, the AI's reading of each post and error stack traces.

```powershell
$env:LOG_LEVEL = "debug"; pnpm start     # PowerShell
LOG_LEVEL=debug pnpm start               # bash
```

A failed run logs the error and exits with code 1.

Every line is also appended to **`logs/<date>.txt`**, one file per UTC day (the date in the timestamps), so you can read a past run back, for example to settle a stuck e-mail. The folder is created on the first line and is git-ignored. If the file can't be written, the run goes on with terminal logging only and says so once.

## Scripts

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `pnpm start`         | Run `src/main.ts` via `tsx`       |
| `pnpm test`          | Run `src/**/*.test.ts` with the Node test runner |
| `pnpm typecheck` | Type-check with `tsc --noEmit`    |
| `pnpm check:classifier` | Compare the job-offer rule with `data/labels.json` |
| `pnpm sql <file.sql> [db]` | Run a SQL file read-only and print the rows (default db: `data/posts.db`) |
| `pnpm outreach`  | Prepare drafts (syncing contacts first), review them, then send the approved ones |

## Project structure

Layered layout, with dependencies pointing inward:

```
src/
  main.ts                          Entry point: wires everything together
  cliArgs.ts                       Picks the one command of a run and reads its values
  domain/
    SearchQuery.ts                 Validated search keywords (rejects empty input)
    Post.ts                        Validated captured post + duplicate fingerprint
    nearDuplicate.ts               Detects reworded copies and reshares (phrase overlap)
    jobOfferRules.ts               Job-offer keyword dictionary and exclusions (data)
    classifyPost.ts                Decides whether a post is a job offer, and why
    extractEmails.ts               Finds the e-mail addresses in a post
    Contact.ts                     A person to e-mail, with the allowed status moves
    detectLanguage.ts              en / pt / es from common words (word lists in languageWords.ts)
    mentionsTimeZone.ts            Whether a post cares about time zones
    Profile.ts                     Parses data/profile.md
    buildEmailPrompt.ts            The provider-neutral prompt for one e-mail
    checkEmailStyle.ts             The plain-style rules (phrase lists in emailStyleRules.ts)
    messageText.ts                 The To:/Subject:/body text used when editing a draft
    formatDraftReview.ts           The --review screen: the post's text, then the draft
    sending.ts                     Retry backoff, send caps, the pause between e-mails, Message-IDs
    remoteWork.ts                  The remote rule and phrase matching (word lists in remoteRules.ts)
    learnedPhrase.ts               Whether a blocking phrase from the AI may take effect
    draftFingerprint.ts            What a draft was written from, so unchanged drafts are kept
    formatConstraints.ts           The --constraints table
    formatSentList.ts              The --sent list
  application/
    CapturePosts.ts                Use case: search, collect posts, save the new remote offers
    ApplyToLink.ts                 Use case: one post from its link to a sent e-mail
    ManageConstraints.ts           Use case: list, add and switch the blocking phrases
    ConstraintRepository.ts        Port: where the blocking phrases are stored
    SyncContacts.ts                Use case: one contact per address in the saved offers
    MarkContact.ts                 Use case: change a contact's status
    PrepareDrafts.ts               Use case: draft new contacts, rewrite or cancel unsent drafts
    ReviewDrafts.ts                Use case: approve, edit, skip or block each draft
    SendOutbox.ts                  Use case: send the due e-mails within the caps, with retries
    SendTestEmail.ts               Use case: one test e-mail to check the mailbox setup
    Pacing.ts                      Clock, sleep and random, injected so sending can be tested
    MailSender.ts                  Port: delivers one e-mail; failures say temporary, permanent or auth
    ContactRepository.ts           Port: where contacts, their history and outbox rows are stored
    EmailWriter.ts                 Port: writes one e-mail from a prompt (any AI provider)
    ProfileSource.ts               Port: where the profile text comes from
    DraftReviewer.ts               Port: shows a draft and returns the decision
    SearchPage.ts                  Port: a job board search page that yields posts
    PostPage.ts                    Port: a job board page that shows one post
    PostRepository.ts              Port: where captured posts are stored
    Logger.ts                      Port: where the app reports what it is doing
  infrastructure/                  One folder per external concern
    browser/browser.ts             Launches Chromium (headless or headed) with a persistent profile
    config/env.ts                  Loads .env and reads the AI and sending settings, checks the resume
    config/envFile.ts              Finds problems in the .env text (UTF-16, broken lines, typos in keys)
    email/                         SmtpMailSender (nodemailer, TLS on 465) and smtpErrors (reply codes → failure kind)
    llm/                           AnthropicEmailWriter (the only Anthropic-specific code) and the provider factory
    profile/FileProfileSource.ts   Reads data/profile.md
    terminal/TerminalDraftReviewer.ts  The interactive review prompt and editor
    linkedin/                      Everything LinkedIn-specific
      LinkedInSearchPage.ts        Playwright implementation of SearchPage: login wall, scrolling, reading post boxes
      linkedInPostBox.ts           Parses a raw post box into a Post (time, counts, links)
      LinkedInPostPage.ts          Playwright implementation of PostPage: reads a single post's page
      linkedInPostLink.ts          Checks a link to a post (feed, group, shared or short link)
      linkedInSearchUrl.ts         Builds the LinkedIn search URL
    logging/
      ConsoleLogger.ts             Levelled key=value logs on stderr (LOG_LEVEL)
      fileLog.ts                   Also appends each log line to logs/<UTC date>.txt
    persistence/
      database.ts                  Opens the SQLite file, applies prisma/migrations, returns the Prisma client
      PrismaPostRepository.ts      Prisma implementation of PostRepository (FTS5 search via raw SQL, list all, duplicate cleanup)
      PrismaContactRepository.ts   Prisma implementation of ContactRepository, incl. the outbox (same database file)
      PrismaConstraintRepository.ts  Prisma implementation of ConstraintRepository (same database file)
prisma/
  schema.prisma                    The data model (same tables and columns as before Prisma)
  migrations/                      SQL migrations, incl. the FTS5 table and trigger Prisma can't model
src/generated/prisma/              Generated Prisma client (git-ignored; `pnpm install` or `pnpm exec prisma generate` makes it)
scripts/                           Dev tools, not part of the app
  check-classifier.ts              Compares the job-offer rule with data/labels.json
  run-sql.ts                       Runs a .sql file read-only and prints the rows
sql/
  job-offers.sql                   Verification query: the job-offer rule in plain SQL
```

## Notes

- `.browser-profile/` holds your LinkedIn session cookies. It is git-ignored; never commit or share it.
- `.env` holds your API key and the mailbox password. It is git-ignored; never commit or share it.
- Automating LinkedIn may violate its Terms of Service. Use responsibly and at your own risk.
