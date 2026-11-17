# 003 – Capture posts from the search page

- **Status:** Implemented
- **Created:** 2026-11-17

## Summary
Scroll the LinkedIn content search results, extract the data from each post box and save it with the store from spec 002. A `--saved-data` flag lists everything stored.

## Motivation
Spec 001 opens the search and spec 002 stores posts. This feature connects them, so a run turns search results into saved job leads. It answers spec 001's open question: extract author, headline, body, link, date and counts.

## User scenarios
- **Given** the user runs `npm start -- "react remote"`, **when** results load, **then** the app scrolls down, saves each new post and prints how many were found, saved and skipped as duplicates. Then it closes the browser (this replaces spec 001's "wait for the window to close").
- **Given** a post was saved on an earlier run, **when** it shows up again, **then** it is counted as a duplicate and not stored twice.
- **Given** the user runs `npm start -- --saved-data`, **then** every stored post is printed, newest first, and no browser is opened.
- **Given** the database is empty, **when** `--saved-data` runs, **then** the app says no posts are saved.

## Requirements
- **FR-1:** The app scrolls at most 10 times, pausing about 2.5 s between scrolls, and stops early when a scroll shows no new posts (constitution rule 7).
- **FR-2:** Post boxes are read after every scroll and merged by id, so posts that LinkedIn removes from the page while scrolling are not lost.
- **FR-3:** Each box gives: external id, author name, author profile URL, author headline, body, posted date (estimated from relative times like `4d`), reaction/comment/repost counts, and the post URL when the page exposes the post id.
- **FR-4:** A box with no text (e.g. a repost without commentary) is skipped.
- **FR-5:** Counts like `1,234` and `1.2K` are parsed. An empty count is 0.

## Acceptance criteria
- [x] Box → `Post` parsing is unit tested (id, author, headline, time, counts, URL, empty body)
- [x] The capture use case is unit tested with fakes (counts saved vs duplicate)
- [x] `findAll` returns every stored post, newest first (unit tested)
- [x] A manual run against LinkedIn saves posts, and `--saved-data` lists them

## Out of scope
- Clicking "… more" to expand bodies. The full text is already in the DOM.
- Opening each post to get its URL when the page doesn't expose the id
- Pagination by button, and a CLI flag for the scroll limit

## Open questions
- None
