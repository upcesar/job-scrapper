# 004 – Plan

Spec: [spec.md](spec.md)

## Approach
A `Logger` port in `application/` and a `ConsoleLogger` adapter in `infrastructure/logging/`. `main.ts` creates one logger per scope (`main`, `capture`, `linkedin`) and injects them. `launchBrowser` takes a `headless` option. `LinkedInSearchPage` takes a `waitForLogin` option: in headed mode it waits as before, and in headless mode it throws a clear error.

## Constitution check
- [x] Layering respected (the port is in application, the adapter in infrastructure)
- [x] Infrastructure folders do not import each other (`linkedin/` uses the application port)
- [x] Sign-in stays manual (rule 5). No evasion (rule 7)

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| application    | `Logger.ts`, `CapturePosts.ts` | New port. Log each post's result |
| infrastructure | `logging/ConsoleLogger.ts`, `browser/browser.ts`, `linkedin/LinkedInSearchPage.ts` | Adapter, headless option, scroll logs, fail fast on login wall |
| main.ts        | `main.ts` | `--headed`, `LOG_LEVEL`, run timing, error handling with exit code |

## Testing strategy
Unit: logger format and levels (with an injected clock and writer), headless login wall, `CapturePosts` logging. Manual: one headless run at `LOG_LEVEL=debug`.

## Risks and alternatives
- LinkedIn could serve headless browsers differently. A probe on 2026-11-17 got the normal results page. If that changes, `--headed` still works.
- A logging library (pino, winston) was rejected. Four levels and one line format don't need a dependency.
