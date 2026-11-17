# 004 – Console logging and headless mode

- **Status:** Implemented
- **Created:** 2026-11-17

## Summary
Runs happen in the background by default (headless browser) and report what they do through structured, levelled console logs. A `--headed` flag opens a visible window for signing in.

## Motivation
With no visible window, the logs are the only way to see what a run did, why it found few posts, or where it failed. Headless runs don't take over the screen and can be scheduled.

## User scenarios
- **Given** the user is signed in, **when** they run `npm start`, **then** no window opens and the run logs each step (open, scrolls, posts collected, saved, duplicates, duration).
- **Given** the user is not signed in, **when** a headless run hits the login wall, **then** it logs an error telling them to run `npm start -- --headed` and exits with code 1. It does not wait forever.
- **Given** the user runs `npm start -- --headed`, **then** a visible window opens and the run waits for a manual sign-in, as in spec 001.
- **Given** `LOG_LEVEL=debug`, **then** per-scroll and per-post details are also logged.
- **Given** `npm start -- --saved-data > posts.txt`, **then** the file holds only the post listing, because logs go to stderr.
- **Given** a run fails, **then** the error is logged and the exit code is 1. The stack trace is logged at debug level.

## Requirements
- **FR-1:** The browser is headless unless `--headed` is passed.
- **FR-2:** Log line format: `<ISO time> <LEVEL> [<scope>] <message> key=value ...`. Values with spaces or quotes are JSON-quoted.
- **FR-3:** Levels: `debug`, `info`, `warn`, `error`. `LOG_LEVEL` sets the minimum level. The default, and the fallback for unknown values, is `info`.
- **FR-4:** Logs are written to stderr. Program output (the `--saved-data` listing) stays on stdout.
- **FR-5:** Logging sits behind a `Logger` port, so use cases and adapters never call `console` directly.
- **FR-6:** The browser identifies itself as it is. No user-agent spoofing (constitution rule 7).

## Acceptance criteria
- [x] Formatting, level filtering and level parsing are unit tested
- [x] Headless login wall fails fast with a clear message (unit tested)
- [x] `CapturePosts` logs each post's result at debug level (unit tested)
- [x] A manual headless run captures posts and logs the steps

## Out of scope
- Log files, JSON log output, metrics or tracing backends
- Signing in headlessly (constitution rule 5)

## Open questions
- None
