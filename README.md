# job-scrapper

A small TypeScript tool that opens a LinkedIn **content (posts) search** for a set of keywords in a headless Chromium browser driven by [Playwright](https://playwright.dev). It scrolls through the results, extracts each post (author, headline, text, date, counts, links) and saves the new **job offers** to a local SQLite database, discarding duplicates and posts that aren't job offers.

## Quick start

Requirements: Node.js (with ESM support) and npm.

```bash
npm install
npx playwright install chromium   # one-time browser download
npm start                         # searches for ".NET contracts"
npm start -- "react remote"       # custom keywords
npm start -- --saved-data         # list every saved job offer (no browser)
npm start -- --headed             # visible window, needed to sign in
npm start -- --remove-duplicates  # delete stored copies of the same post, keeping the earliest
npm start -- --remove-non-job-offers  # delete stored posts the job-offer rule rejects
npm start -- --reclassify         # re-apply the job-offer rule to the stored flags
npm start -- --sync-contacts      # one contact per e-mail address in the saved offers
npm start -- --contacts [status]  # list contacts, optionally only one status
npm start -- --contact <id>       # one contact: its posts and status history
npm start -- --mark <id> <status> ["note"]  # change a contact's status
npm run outreach                  # the outreach steps in order (see Contacts)
```

Each run does **one** command. Passing two (e.g. `--sync-contacts --contacts`), or a flag the app doesn't know (a typo, or one from a later phase such as `--prepare`), stops with an error before anything happens; run them one after another, or use `npm run outreach`.

**First run:** sign in with `npm start -- --headed`. Log in in the opened window; the script waits and continues once you reach the search results. The session is saved in `.browser-profile/`, so later headless runs stay signed in. A headless run that hits the login wall stops with an error telling you to do this.

Each run scrolls up to 10 times (about 2.5 s apart), logs how many posts were found, discarded as not job offers, saved and skipped as duplicates, then closes the browser. Posts are stored in `data/posts.db`.

A post counts as a duplicate, and is not stored, when it has the same LinkedIn id as a stored post, the same opening text, or at least 80% of its wording in common with one (reworded reposts and reshares). See [spec 005](specs/005-near-duplicates/spec.md).

## Job offers

Many captured posts aren't job offers (legal articles about contracts, vendor pitches, career advice). A keyword rule in `src/domain/` ([spec 006](specs/006-classify-job-offers/spec.md)) checks each post, and **only job offers are saved** ([spec 007](specs/007-store-only-job-offers/spec.md)). The rule looks for six kinds of signal: `hiring`, `contract` (C2C, W2, freelance, IR35…), `work_mode`, `skills`, `email` and `salary`.

A post is a job offer when it has a hiring or contract signal, at least two signals besides salary, and none of the exclusion phrases. The signals are stored with each post:

```sql
SELECT id, author_name, job_signals FROM posts;
```

**Discarded posts are never stored.** A real offer the rule wrongly rejects is lost without a trace in the database. To spot one, run with `LOG_LEVEL=debug`: every discarded post is logged with its author, signals and opening text.

After changing the dictionary in `src/domain/jobOfferRules.ts`:

1. Run `npm run check:classifier -- data/labelled-posts.db` to compare the rule with your hand labels in `data/labels.json` (`{ "jobOffer": [ids], "notJobOffer": [ids] }`, local only). It lists every false positive and missed offer. Use the labelled snapshot, because the live database no longer holds the rejected posts, so it can't show missed offers.
2. Run `npm run sql -- sql/job-offers.sql data/labelled-posts.db`. This is the verification query: the same rule written in plain SQL, kept as an independent reference. It should still return the 91 labelled offers. If you changed the rule on purpose, update the query to match.
3. Run `npm start -- --reclassify` to update the stored signals, and `npm start -- --remove-non-job-offers` to delete posts the new rule rejects.

## Contacts

E-mail outreach is being built in phases ([design](specs/008-email-outreach/design.md)). The first phase ([spec 008](specs/008-email-outreach/spec.md)) turns the saved offers into **contacts**: one per e-mail address found in the post text, named after the post's author. A later post with a known address is linked to the existing contact, never turned into a second one.

- `--sync-contacts` creates the missing contacts and logs the totals. Running it again changes nothing.
- `--contacts [status]` lists them; `--contact <id>` shows one with its posts and every status change.
- `--mark <id> <status> ["note"]` records what happened, e.g. `--mark 12 replied "call on Friday"`. Only the moves in the [status table](specs/008-email-outreach/spec.md#status-transitions) are allowed; `do_not_contact` is final.
- `npm run outreach` chains the steps that exist so far and stops at the first failure. Today that is sync, then the list of `new` contacts; drafting, review and sending join it in later phases.

On the current data, 62 of the 91 saved offers contain an address (exactly the posts with the `email` signal), giving 61 contacts, since one recruiter posted twice. The other 29 offers have no address and are only reachable on LinkedIn.

## Logging

Every step is logged to **stderr** as one line: time, level, scope and `key=value` fields. Program output, such as the `--saved-data` listing, stays on stdout, so `npm start -- --saved-data > posts.txt` writes only posts.

```
2026-11-17T21:19:29.384Z INFO  [linkedin] Collected posts boxes=18 posts=18 skippedWithoutText=0
2026-11-17T23:14:35.901Z INFO  [main] Capture finished found=72 notJobOffers=38 saved=0 duplicates=34 durationMs=30998
```

Set `LOG_LEVEL` to `debug`, `info` (default), `warn` or `error`. `debug` adds per-scroll counts, per-post saved/duplicate lines and error stack traces.

```powershell
$env:LOG_LEVEL = "debug"; npm start     # PowerShell
LOG_LEVEL=debug npm start               # bash
```

A failed run logs the error and exits with code 1.

## Scripts

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm start`         | Run `src/main.ts` via `tsx`       |
| `npm test`          | Run `src/**/*.test.ts` with the Node test runner |
| `npm run typecheck` | Type-check with `tsc --noEmit`    |
| `npm run check:classifier` | Compare the job-offer rule with `data/labels.json` |
| `npm run sql -- <file.sql> [db]` | Run a SQL file read-only and print the rows (default db: `data/posts.db`) |
| `npm run outreach`  | Sync contacts, then list the `new` ones |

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
  application/
    CapturePosts.ts                Use case: search, collect posts, save the new ones
    SyncContacts.ts                Use case: one contact per address in the saved offers
    MarkContact.ts                 Use case: change a contact's status
    ContactRepository.ts           Port: where contacts and their history are stored
    SearchPage.ts                  Port: a job board search page that yields posts
    PostRepository.ts              Port: where captured posts are stored
    Logger.ts                      Port: where the app reports what it is doing
  infrastructure/                  One folder per external concern
    browser/browser.ts             Launches Chromium (headless or headed) with a persistent profile
    linkedin/                      Everything LinkedIn-specific
      LinkedInSearchPage.ts        Playwright implementation of SearchPage: login wall, scrolling, reading post boxes
      linkedInPostBox.ts           Parses a raw post box into a Post (time, counts, links)
      linkedInSearchUrl.ts         Builds the LinkedIn search URL
    logging/
      ConsoleLogger.ts             Levelled key=value logs on stderr (LOG_LEVEL)
    persistence/
      SqlitePostRepository.ts      SQLite implementation of PostRepository (FTS5 search, list all, duplicate cleanup)
      SqliteContactRepository.ts   SQLite implementation of ContactRepository (same database file)
scripts/                           Dev tools, not part of the app
  check-classifier.ts              Compares the job-offer rule with data/labels.json
  run-sql.ts                       Runs a .sql file read-only and prints the rows
sql/
  job-offers.sql                   Verification query: the job-offer rule in plain SQL
```

## Notes

- `.browser-profile/` holds your LinkedIn session cookies. It is git-ignored; never commit or share it.
- Automating LinkedIn may violate its Terms of Service. Use responsibly and at your own risk.
