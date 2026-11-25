# 015 – Do not e-mail the same recruiter or company twice

- **Status:** Implemented
- **Created:** 2026-11-25
- **Builds on:** [../009-ai-drafts/spec.md](../009-ai-drafts/spec.md) (`--prepare`) and [../010-sending/spec.md](../010-sending/spec.md) (the outbox).

## Summary
Before `--prepare` has the AI draft an e-mail for a contact, it checks what has already been sent. A contact is skipped, and stays `new`, when the same mailbox has been written to before, or when another person at the same company was written to recently or is already waiting in the queue. Every skip is logged with its reason, and the run summary counts them.

## Motivation
- Today the only guard is the contact's status: `--prepare` drafts contacts that are `new`, and a contact is unique per address. That stops the exact same address from being drafted twice in normal use.
- It does not stop the cases that look like spam from the recruiter's side. In the current data, 16 contacts share `gmail.com` (free mail, so unrelated people) but also `epsoftinc.com` has 3 contacts and all 3 were e-mailed, and ten other company domains have 2 contacts that were both e-mailed. A staffing company that receives three near-identical e-mails from one sender in one day marks the sender as spam, and the mailbox is new.
- The same mailbox can appear under two addresses: `anna.k@gmail.com`, `annak@gmail.com` and `annak+jobs@gmail.com` all reach one inbox. The contact table treats them as three contacts.
- The history can be incomplete. A contact moved by hand (`--mark <id> emailed`) has no outbox row, and a contact whose status was changed back by mistake would be drafted again.

## User scenarios
- **Given** a `new` contact whose address (or the same Gmail mailbox, ignoring dots and `+tags`) belongs to a contact that has already been e-mailed, **when** the user runs `--prepare`, **then** no draft is written, the contact stays `new`, and the log says `Skipped: already e-mailed` with the earlier contact's id and date.
- **Given** three `new` contacts at `epsoftinc.com` and no earlier mail to that company, **when** the user runs `--prepare`, **then** the oldest contact gets a draft and the other two are skipped with `Skipped: same company in the queue` and the id of the contact that got the draft.
- **Given** a contact at `acme.io` was e-mailed 10 days ago and the cool-down is 30 days, **when** a new contact at `acme.io` appears and `--prepare` runs, **then** it is skipped with `Skipped: same company e-mailed on 2026-11-15`. **When** `--prepare` runs again 21 days later, **then** the contact is drafted.
- **Given** two `new` contacts at `gmail.com` (or `outlook.com`, `yahoo.com` and other free-mail providers), **when** `--prepare` runs, **then** both get drafts, because the domain says nothing about the company.
- **Given** a contact marked `emailed` by hand with `--mark`, **when** another contact at the same company is new, **then** the date of that `emailed` change counts as the earlier e-mail.
- **Given** the user has set the cool-down to 0, **when** `--prepare` runs, **then** the company check is off. The same-mailbox check stays on.
- **Given** every `new` contact is skipped, **when** `--prepare` finishes, **then** it exits with code 0, no AI call is made, and the summary says how many were skipped and why.

## Requirements
- **FR-1 (same mailbox):** An address is compared in a normal form: lower case, trimmed, and for `gmail.com` and `googlemail.com` with dots removed from the local part and anything after a `+` dropped. A `new` contact is skipped when another contact with the same normal form is not `new`, or has an outbox row that is not cancelled. The log names the earlier contact's id and its latest `emailed` or `sent` date.
- **FR-2 (same company, queue):** Within one run, once a contact at a company domain gets a draft, the later `new` contacts at that domain are skipped. Contacts in `drafted` or `queued` status count the same way in later runs, so a draft waiting for review or sending blocks a second e-mail to that company.
- **FR-3 (same company, cool-down):** A `new` contact is skipped when any contact at the same company domain was e-mailed less than `SAME_COMPANY_DAYS` days ago. The date is the latest of the outbox `sent_at` and the time of the contact's change to `emailed`, so hand-marked contacts count. A contact whose status is later `replied`, `interview`, `rejected` or `closed` still counts, because it was e-mailed.
- **FR-4 (company domain):** The company is the part after `@`, lower case, matched exactly. Free-mail providers are never treated as a company: gmail.com, googlemail.com, outlook.com, hotmail.com, live.com, yahoo.com, icloud.com, me.com, aol.com, proton.me, protonmail.com, gmx.com, mail.com and zoho.com. The list lives in one file in `domain/`.
- **FR-5 (setting):** `SAME_COMPANY_DAYS` in `.env` is a whole number of days, default 30, and `0` turns the company check off (FR-2 and FR-3). A wrong value stops `--prepare`, and only it, with a one-line message that names the setting. `.env.example` and the README describe it.
- **FR-6 (skip, never change):** A skipped contact stays `new`, gets no outbox row and no status change, and is checked again on the next `--prepare`. The user can end the waiting with `--mark <id> skipped`.
- **FR-7 (no AI call):** The checks run before the post is loaded into a prompt. A skipped contact costs no tokens.
- **FR-8 (report):** Every skip logs one `info` line: the contact id, the reason (`already e-mailed`, `same company in the queue`, `same company e-mailed`), the earlier contact's id and the date. The `Drafts prepared` summary gains `skippedRepeat`, the number skipped by these checks.
- **FR-9 (layers):** The decision is a pure function in `domain/` (normal form, company, free-mail list, whether to skip and why), tested without a database. `ContactRepository` gains one read method that returns, for the `new` contacts, the facts the function needs. `PrepareDrafts` calls both and stays free of SQL.
- **FR-10 (existing rule kept):** Contacts that are not `new` are still never drafted, and the post checks of spec 009 and spec 006 are unchanged.

## Acceptance criteria
- [x] A `new` contact with the same normal-form address as a contacted one is skipped, with a log line naming the earlier contact.
- [x] `anna.k+jobs@gmail.com` and `annak@googlemail.com` are the same mailbox; `a.k@outlook.com` and `ak@outlook.com` are not.
- [x] Three `new` contacts at one company in one run give one draft and two skips.
- [x] A contact in `drafted` or `queued` status blocks a new contact at the same company; a `new` contact with no other contact at its company is drafted.
- [x] A contact e-mailed 29 days ago blocks a new contact at its company with a 30-day setting; one e-mailed 31 days ago does not.
- [x] A contact moved to `emailed` with `--mark`, with no outbox row, counts for the cool-down by the time of that change.
- [x] Two contacts at `gmail.com` are both drafted.
- [x] `SAME_COMPANY_DAYS=0` turns the company check off and keeps the same-mailbox check; `SAME_COMPANY_DAYS=abc` stops `--prepare` with a one-line message and exit code 1 before any AI call, while `--contacts`, `--mark` and the other commands still work without the setting.
- [x] A skipped contact stays `new`, has no outbox row, and is drafted on a later run once the cool-down has passed.
- [x] No AI call is made for a skipped contact (test with a writer that fails if called).
- [x] `Drafts prepared` reports `skippedRepeat`, and each skip has its own `info` line.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Matching people by name, company name or LinkedIn profile. Only the address and its domain are compared.
- Companies that use several domains, and subdomains (`mail.acme.com` is not `acme.com`).
- Checking the mailbox's real Sent folder, or any history outside this database. If the database is lost, the history is lost with it.
- `--send`, `--review` and `--approve-all`. They are not changed; the queue check in FR-2 only stops `--prepare` from creating a second draft.
- A flag to override a skip for one run. The user's options are to wait, or to write to that contact by hand and `--mark` it.
- Follow-up e-mails to the same contact.

## Decisions
The three questions were answered by taking the spec's own defaults, as the user asked for the spec to be implemented as written:
- **Cool-down:** 30 days (`SAME_COMPANY_DAYS`, `0` turns the company check off).
- **Same company:** the contact is skipped, not drafted with a warning.
- **Free-mail list:** the list in FR-4, kept in `src/domain/freeMailDomains.ts`. Add a provider there.

## Check on real data
Replaying the 132 contacts e-mailed so far in the order they were sent, the 30-day checks would have skipped 9 of them (same company or same mailbox as an earlier e-mail). At the time of the check no contact was `new`, so `--prepare` skipped nothing and made no AI call.
