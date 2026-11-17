# job-scrapper

A small TypeScript tool that opens a LinkedIn **content (posts) search** for a set of keywords in a headless Chromium browser driven by [Playwright](https://playwright.dev). It scrolls through the results, extracts each post (author, headline, text, date, counts, links) and saves new ones to a local SQLite database, skipping duplicates.

## Quick start

Requirements: Node.js (with ESM support) and npm.

```bash
npm install
npx playwright install chromium   # one-time browser download
npm start                         # searches for ".NET contracts"
npm start -- "react remote"       # custom keywords
npm start -- --saved-data         # list every saved post (no browser)
npm start -- --saved-data --jobs  # list only job offers
npm start -- --headed             # visible window, needed to sign in
npm start -- --remove-duplicates  # delete stored copies of the same post, keeping the earliest
npm start -- --reclassify         # re-apply the job-offer rule to every stored post
```

**First run:** sign in with `npm start -- --headed`. Log in in the opened window; the script waits and continues once you reach the search results. The session is saved in `.browser-profile/`, so later headless runs stay signed in. A headless run that hits the login wall stops with an error telling you to do this.

Each run scrolls up to 10 times (about 2.5 s apart), logs how many posts were found, saved and skipped as duplicates, then closes the browser. Posts are stored in `data/posts.db`.

A post counts as a duplicate, and is not stored, when it has the same LinkedIn id as a stored post, the same opening text, or at least 80% of its wording in common with one (reworded reposts and reshares). See [spec 005](specs/005-near-duplicates/spec.md).

## Job offers

Many captured posts aren't job offers (legal articles about contracts, vendor pitches, career advice). Each post is classified when it is saved, by a keyword rule in `src/domain/` ([spec 006](specs/006-classify-job-offers/spec.md)). The rule looks for six kinds of signal: `hiring`, `contract` (C2C, W2, freelance, IR35…), `work_mode`, `skills`, `email` and `salary`.

A post is a job offer when it has a hiring or contract signal, at least two signals besides salary, and none of the exclusion phrases. The result is stored, so SQL can use it:

```sql
SELECT id, author_name, job_signals FROM posts WHERE is_job_offer = 1;
```

After changing the dictionary in `src/domain/jobOfferRules.ts`:

1. Run `npm run check:classifier` to compare the rule with your hand labels in `data/labels.json` (`{ "jobOffer": [ids], "notJobOffer": [ids] }`, local only). It lists every false positive and missed offer.
2. Run `npm start -- --reclassify` to update the stored results.

## Logging

Every step is logged to **stderr** as one line: time, level, scope and `key=value` fields. Program output, such as the `--saved-data` listing, stays on stdout, so `npm start -- --saved-data > posts.txt` writes only posts.

```
2026-11-17T21:19:29.384Z INFO  [linkedin] Collected posts boxes=18 posts=18 skippedWithoutText=0
2026-11-17T21:19:29.402Z INFO  [main] Capture finished found=18 saved=1 duplicates=17 durationMs=13893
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

## Project structure

Layered layout, with dependencies pointing inward:

```
src/
  main.ts                          Entry point: wires everything together
  domain/
    SearchQuery.ts                 Validated search keywords (rejects empty input)
    Post.ts                        Validated captured post + duplicate fingerprint
    nearDuplicate.ts               Detects reworded copies and reshares (phrase overlap)
    jobOfferRules.ts               Job-offer keyword dictionary and exclusions (data)
    classifyPost.ts                Decides whether a post is a job offer, and why
  application/
    CapturePosts.ts                Use case: search, collect posts, save the new ones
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
```

## Notes

- `.browser-profile/` holds your LinkedIn session cookies. It is git-ignored; never commit or share it.
- Automating LinkedIn may violate its Terms of Service. Use responsibly and at your own risk.
