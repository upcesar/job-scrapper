# 001 – Open LinkedIn search

- **Status:** Implemented
- **Created:** 2026-11-16 (written retroactively from the existing code)

## Summary
Opens a LinkedIn content (posts) search for given keywords in a visible Chromium window, so the user can browse results. It is the base for later scraping features.

## Motivation
Job leads are often posted as LinkedIn posts. Starting from a reliable, signed-in search page is the first step toward collecting them.

## User scenarios
- **Given** the user runs `npm start -- "react remote"`, **when** the browser opens, **then** it shows LinkedIn content search results for "react remote".
- **Given** no keywords are passed, **when** the app starts, **then** it searches for ".NET contracts".
- **Given** the user is not signed in, **when** LinkedIn shows the login or authwall page, **then** the app tells the user to sign in and continues once the search results page loads.
- **Given** the user signed in on an earlier run, **when** the app starts again, **then** no new login is needed.
- ~~**Given** the user closes the browser window, **then** the app exits.~~ Superseded by [003](../003-capture-posts/spec.md): the app closes the browser itself after capturing.

## Requirements
- **FR-1:** Keywords are trimmed. Empty or whitespace-only keywords are rejected with an error.
- **FR-2:** The search URL is `https://www.linkedin.com/search/results/content/` with `keywords` and `origin=SWITCH_SEARCH_VERTICAL` parameters.
- **FR-3:** The browser runs with a persistent profile in `.browser-profile/`. ~~Headed~~ Headless by default since [004](../004-observability-headless/spec.md). `--headed` opens a window for signing in.
- **FR-4:** The app never handles credentials. Sign-in is manual.

## Acceptance criteria
- [x] URL building is unit tested (`linkedInSearchUrl.test.ts`)
- [x] Empty keywords are rejected (unit tested)
- [x] The login wall is detected and waited out with no timeout
- [x] The session persists between runs

## Out of scope
- Extracting or storing results
- Job boards other than LinkedIn
- ~~Headless mode~~ Added in [004](../004-observability-headless/spec.md)

## Open questions
- Resolved in [003](../003-capture-posts/spec.md): author, headline, text, links, date and counts.
