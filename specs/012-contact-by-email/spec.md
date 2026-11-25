# 012 – Find a contact by e-mail address

- **Status:** Implemented
- **Created:** 2026-11-25
- **Builds on:** [../008-email-outreach/design.md](../008-email-outreach/design.md), which added `--contact <id>`.

## Summary
`pnpm start --contact` shows one contact (its status, posts and status history), and `--mark` changes its status, but both take only the numeric id. The id is internal, and the user usually has an e-mail address in hand: a recruiter's reply, a bounce, a LinkedIn message. This change lets `--contact` and `--mark` take either an id or an e-mail address, with the same behaviour as before.

## Motivation
- To check "did I already write to anna@acme.io?", the user must list every contact with `--contacts`, find the row by eye, and then run `--contact <id>`. The address is the key they know, and the database already treats it as unique.
- `--mark` is the command run right after a lookup ("she replied", "do not contact"). Finding the id from an address first is a wasted step.

## User scenarios
- **Given** a stored contact with the address `anna@acme.io`, **when** the user runs `pnpm start --contact anna@acme.io`, **then** the output is the same as `--contact <id>` for that contact.
- **Given** the user types the address in other letter case (`Anna@Acme.IO`) or with spaces around it, **when** the command runs, **then** it still finds the contact, since stored addresses are lower case and trimmed.
- **Given** an argument that is only digits (`42`), **when** the command runs, **then** it is read as an id, exactly as today.
- **Given** an address that no contact has, **when** the command runs, **then** it exits with code 1 and says `No contact with e-mail anna@acme.io.`
- **Given** an argument that is neither digits nor an address (`anna`), **when** the command runs, **then** it exits with code 1 and prints the usage line.
- **Given** no argument, **when** the command runs, **then** it prints the usage line, as today.
- **Given** `pnpm start --mark anna@acme.io replied "call on Friday"`, **when** the contact exists, **then** it makes the same change as `--mark <id> replied "call on Friday"`, and an unknown address changes nothing and says `No contact with e-mail anna@acme.io.`

## Requirements
- **FR-1:** `--contact` accepts one argument: a whole number (an id) or an e-mail address (it contains `@`). Anything else is a usage error.
- **FR-2:** An address is trimmed and lower-cased with the same rule `Contact.create` uses, then matched exactly against the stored address. No partial or domain matches.
- **FR-3:** A found contact is printed by the same code path as today (`printContact`), so the output has the same fields whichever way it was found.
- **FR-4:** `ContactRepository` gains `findByEmail(email): Promise<StoredContact | null>`. The Prisma implementation reads through the existing unique index on `contacts.email`.
- **FR-5:** The usage line is `Usage: pnpm start --contact <id|email>` in the error, in `--help` and in the README.
- **FR-6:** `--mark` takes the same first argument (FR-1, FR-2). The address is turned into an id before `MarkContact` runs, so the status rules, the note and the queued-contact handling are unchanged. Its usage line is `Usage: pnpm start --mark <id|email> <status> ["note"]`.
- **FR-7:** Nothing is written, and the command needs no `.env` setting.

## Acceptance criteria
- [x] `--contact <address>` prints the same text as `--contact <id>` for the same contact.
- [x] Upper-case and padded addresses find the contact.
- [x] A digits-only argument is still an id, and an unknown id keeps its current error.
- [x] An unknown address gives `No contact with e-mail <address>.` and exit code 1.
- [x] `--contact anna` (no `@`, not a number) and `--contact` alone print the usage line.
- [x] `findByEmail` is covered by a repository test (found, not found, case-insensitive input) and the argument parsing by a unit test.
- [x] `--help` and the README show `<id|email>` for both commands.
- [x] `--mark <address> <status>` changes the same contact as `--mark <id> <status>`; an unknown address changes nothing and exits with code 1.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Partial matches (part of an address, or all contacts at a domain). `--contacts` and `pnpm sql` already cover listing and ad hoc queries.
- Looking up `--outbox-resolve` by address. It takes an outbox row id, not a contact.
- Showing the contact's outbox e-mails. That belongs to `--outbox`.
- Searching by recruiter name or company.
