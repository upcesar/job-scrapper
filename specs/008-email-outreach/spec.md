# 008 – Contacts

- **Status:** Implemented
- **Created:** 2026-11-18
- **Design:** [design.md](design.md) (phase 1 of 4)

## Summary
Builds a contact for each e-mail address found in the saved job offers, one contact per address. Each contact has a status, and every status change is recorded. The user can list contacts and change their status. This replaces the earlier "follow-up control field" idea. Later phases add drafts (009), sending (010) and follow-ups (011) on top.

## Motivation
Outreach needs to know who to write to, and what has already happened with each person. That way nobody is e-mailed twice, and nobody is e-mailed after saying no.

## Status transitions
| From | Allowed to |
| ---- | ---------- |
| `new` | `drafted`, `skipped`, `emailed`, `do_not_contact` |
| `drafted` | `queued`, `skipped`, `do_not_contact` |
| `queued` | `emailed`, `drafted`, `do_not_contact` |
| `emailed` | `replied`, `interview`, `rejected`, `closed`, `do_not_contact` |
| `replied` | `interview`, `rejected`, `closed`, `do_not_contact` |
| `interview` | `rejected`, `closed`, `do_not_contact` |
| `rejected` | `closed`, `do_not_contact` |
| `skipped`, `closed` | `do_not_contact` |
| `do_not_contact` | nothing (final) |

These three moves were added to the design's diagram:
- `new → emailed`, for people the user already e-mailed by hand.
- `emailed → interview`, for an invitation that is the first reply.
- `interview → rejected`.

## User scenarios
- **Given** saved job offers, **when** the user runs `npm start -- --sync-contacts`, **then** each address found creates one contact with status `new`, and the totals are logged: offers, offers without an address, contacts created, posts linked to existing contacts.
- **Given** contacts already exist, **when** sync runs again, **then** nothing is duplicated and no status changes.
- **Given** `npm start -- --contacts [status]`, **then** contacts are listed with id, status, address, name and number of posts, optionally filtered by status.
- **Given** `npm start -- --contact <id>`, **then** the contact, the URLs of its posts and its status history are shown.
- **Given** `npm start -- --mark <id> <status> ["note"]`, **when** the move is allowed, **then** the status changes and an event is recorded. **Otherwise** the run fails with a clear message and changes nothing.

## Requirements
- **FR-1:** Address extraction is pure domain code.
  - It reads the NFKC-normalised, lowercased text and removes trailing punctuation.
  - It skips `noreply`/`no-reply` addresses and image file names such as `logo@2x.png`.
  - It removes duplicates and keeps the order in which addresses appear.
- **FR-2:** A contact uses the first address of the earliest post it comes from. Its name is that post's author.
- **FR-3:** The address is unique across contacts. A later post with a known address is linked to the existing contact, and that contact's status is left as it is.
- **FR-4:** Every status change, creation included, is written as an event in the same transaction as the change.
- **FR-5:** The new tables live in `data/posts.db` (git-ignored, constitution rule 6).
- **FR-6:** Each run does one command. Two different command flags stop the run with an error before anything happens.
- **FR-7:** `npm run outreach` chains the outreach steps that exist so far, and stops at the first failure. In this phase that is sync, then the list of `new` contacts. Later phases add their steps.

## Acceptance criteria
- [x] Extraction, transitions, sync and mark are unit tested, including the cases in the plan's Review Focus
- [x] `--sync-contacts` on the real database runs twice with the same result and creates nothing the second time
- [x] The number of offers with an address is close to the 62 offers with an `email` signal, and any difference is explained (2026-11-18: exactly 62, no differences; 61 contacts, one address in two posts)
- [x] `npm test` and `npm run typecheck` pass

## Out of scope
- Drafts, templates, sending and follow-ups (phases 009–011).
- Editing a contact's address. If the first address is wrong, that is handled in review (009).
- Contacts for offers without an address (LinkedIn messages).

## Open questions
- None
