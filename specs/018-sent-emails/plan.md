# 018 – Plan: List the sent and failed e-mails

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement [tasks.md](tasks.md) task by task. Its steps use checkbox (`- [ ]`) syntax for tracking.

Spec: [spec.md](spec.md)

**Goal:** `pnpm start --sent [--success|--failed]` lists the successful and failed e-mails, oldest first, with a total.

## Approach
`ContactRepository.listOutbox` already takes a list of statuses and returns every field needed. `main.ts` picks the statuses from the flags, and a new pure function, `formatSentList`, sorts the rows and builds the whole output. There is no new port, use case, repository method or migration.

**Tech stack:** TypeScript (strict, ESM), `node:test`, Prisma on SQLite (unchanged).

## Global constraints
- Columns, in order, one space apart: `#<outbox id>` padded to 5; UTC `YYYY-MM-DD HH:MM`; `#<contact id>` padded to 5; `success` or `failed` padded to 7; address padded to 36 and never cut; subject cut to 40 characters; for failed rows, the subject padded to 40 and then the last error.
- Time: `sentAt` for success, `notBefore` for failed.
- Order: that time, oldest first; equal times by outbox id.
- Totals and empty messages: the table under FR-6 of the spec, copied exactly.
- Usage line: `Usage: pnpm start --sent [--success|--failed]`
- The command reads only and needs no `.env` setting.
- `pnpm test` and `pnpm typecheck` pass before a task is done.

## Review focus
1. A server error spanning several lines: still one line per e-mail.
2. A subject holding a line break or tab: whitespace becomes single spaces.
3. A subject whose 40th character is a space, on a successful row: no trailing space.
4. A `sent` row with no stored time (the column allows it): `unknown`, listed first, not a crash.
5. A subject with an emoji at the cut: kept or dropped whole, never half printed.

Each has a test in task 1.

## Constitution check
- [x] Layering respected: the formatter is in `domain` and imports nothing; `main.ts` wires it.
- [x] No new external access, so no new port.
- [x] No credentials or scraped data committed; test addresses are made up.

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| domain         | `src/domain/formatSentList.ts` (+ test) | New: the `--sent` output |
| application    | none | `listOutbox` is enough |
| infrastructure | none | |
| CLI            | `src/cliArgs.ts` (+ test) | `--sent`, the two modifiers, usage checks, help |
| main.ts        | `src/main.ts` | `case "--sent"` |
| docs           | `README.md`, `specs/README.md`, `spec.md` | List the command; mark implemented |

## Testing strategy
- Unit tests: `formatSentList` (layout, order, totals, review focus) and `pickCommand` (forms and misuses).
- The status filter is already covered by `listOutbox filters by status, oldest first` in `PrismaContactRepository.test.ts`.
- Manual: run the three forms on the real database and compare the totals with a SQL count by status.

## Risks and alternatives
- **No failure time is stored.** Failed rows show `notBefore`. A `failed_at` column was rejected for now: it needs a migration and would be empty for earlier rows.
- **Sorting in `listOutbox`** was rejected: it orders by id, which `--send` and `--outbox` rely on. The formatter sorts.
- **A `printSent` function in `main.ts`**, like `printOutbox`, was rejected: `main.ts` has no tests, and this output has order and edge-case rules worth testing.
