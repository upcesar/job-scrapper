# job-scrapper

A small TypeScript tool that opens a LinkedIn **content (posts) search** for a set of keywords in a real, visible Chromium window driven by [Playwright](https://playwright.dev). It scrolls through the results, extracts each post (author, headline, text, date, counts, links) and saves new ones to a local SQLite database, skipping duplicates.

## Quick start

Requirements: Node.js (with ESM support) and npm.

```bash
npm install
npx playwright install chromium   # one-time browser download
npm start                         # searches for ".NET contracts"
npm start -- "react remote"       # custom keywords
npm start -- --saved-data         # list every saved post (no browser)
```

On the first run LinkedIn will ask you to sign in. Log in in the opened window; the script waits and continues once you reach the search results. The session is saved in `.browser-profile/`, so later runs stay signed in.

Each run scrolls up to 10 times (about 2.5 s apart), prints how many posts were found, saved and skipped as duplicates, then closes the browser. Posts are stored in `data/posts.db`.

## Scripts

| Command             | What it does                      |
| ------------------- | --------------------------------- |
| `npm start`         | Run `src/main.ts` via `tsx`       |
| `npm test`          | Run `src/**/*.test.ts` with the Node test runner |
| `npm run typecheck` | Type-check with `tsc --noEmit`    |

## Project structure

Layered layout, with dependencies pointing inward:

```
src/
  main.ts                          Entry point: wires everything together
  domain/
    SearchQuery.ts                 Validated search keywords (rejects empty input)
    Post.ts                        Validated captured post + duplicate fingerprint
  application/
    CapturePosts.ts                Use case: search, collect posts, save the new ones
    SearchPage.ts                  Port: a job board search page that yields posts
    PostRepository.ts              Port: where captured posts are stored
  infrastructure/                  One folder per external concern
    browser/browser.ts             Launches Chromium with a persistent profile
    linkedin/                      Everything LinkedIn-specific
      LinkedInSearchPage.ts        Playwright implementation of SearchPage: login wall, scrolling, reading post boxes
      linkedInPostBox.ts           Parses a raw post box into a Post (time, counts, links)
      linkedInSearchUrl.ts         Builds the LinkedIn search URL
    persistence/
      SqlitePostRepository.ts      SQLite implementation of PostRepository (FTS5 search, list all)
```

## Notes

- `.browser-profile/` holds your LinkedIn session cookies. It is git-ignored; never commit or share it.
- Automating LinkedIn may violate its Terms of Service. Use responsibly and at your own risk.
