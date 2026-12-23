# 019 – Apply to one post from its link

- **Status:** Implemented
- **Created:** 2026-12-21
- **Builds on:** [009](../009-ai-drafts/spec.md) (drafts and review), [010](../010-sending/spec.md) (sending), [015](../015-no-repeat-outreach/spec.md) (no repeat outreach), [017](../017-remote-only-tailored-drafts/spec.md) (remote-only)

## Summary
`pnpm start -- --direct-link "<post link>"` takes one LinkedIn post through the whole flow of sending a CV: read it, save it, draft the e-mail, review it and send it. No search keywords and no new settings.

## Motivation
A post the user finds on their own can only reach the app through a keyword search that happens to return it. The user wants to answer it right away.

## User scenarios
- **Given** a remote job post with an e-mail address, **when** the user runs the command and approves the draft, **then** one e-mail with the resume is sent to that address.
- **Given** the review screen, **when** the user skips, blocks or quits, **then** nothing is sent, with the same effect as in `--review`.
- **Given** other drafts and approved e-mails are waiting, **then** none of them is shown, changed or sent.
- **Given** a post that is not a job offer or not remote, **then** the command stops and shows the reason.
- **Given** a post without an e-mail address, **then** it is saved, no contact is made and the command says so.
- **Given** an address or company already written to (spec 015), **then** the command stops and shows the reason.
- **Given** the user quit at review, **when** the same link is run again, **then** the same draft is shown.
- **Given** an approved e-mail that was not sent (cap reached, temporary failure), **when** the link is run again, **then** no second e-mail is created and the waiting one is sent if it is due.
- **Given** no saved sign-in, **then** the command says to run with `--headed`, as a search does.

## Requirements
- **FR-1:** `--direct-link <link>` is a command and takes a link to a single LinkedIn post. It may be a feed, group or "Copy link to post" address, or a `lnkd.in/p/…` short link. A missing value, or any other address, is an error with the usage line, raised before a browser opens. A short link that turns out not to lead to a post fails as unreadable. `--headed` works with it. *Changed while planning: the user's real link is a short link to a group post.*
- **FR-2:** Settings needed for drafting and sending, and the resume, are checked before the browser opens.
- **FR-3:** The post is saved under the rules of a search: only remote job offers, and a copy of a stored post is not saved again (the stored one is used).
- **FR-4:** The contact is the first e-mail address in the post, created or linked as `--sync-contacts` does. Only this post's contact is created.
- **FR-5:** The draft is written from this post, with the same prompt, style checks and AI remote verdict as `--prepare`.
- **FR-6:** Review is the `--review` screen, for this one draft. Nothing is sent without approval.
- **FR-7:** After approval, only this contact's e-mail is sent, through the outbox, with the caps, retries and records of `--send`. It shows in `--outbox` and `--sent`, and the status moves `new → drafted → queued → emailed`.
- **FR-8:** Running a link again continues from the contact's status:

| Status | What happens |
|--------|--------------|
| `new` | Draft, review, send |
| `drafted` | Review the existing draft, then send |
| `queued` | Send the waiting e-mail if due; if it is stuck or failed, stop and name `--outbox-resolve` |
| any other | Stop and say the status; nothing is sent |

- **FR-9:** Every stop says why in one line. A stop by a rule (not a job offer, not remote, no address, repeat) exits with code 0; a failure (bad link, post not readable, sign-in, AI or mailbox error) exits with code 1.
- **FR-10:** `--help` and the README list the command.

## Approaches
| Approach | Trade-off |
|----------|-----------|
| **A. A new command that reuses the draft, review and send steps, limited to one contact** (chosen) | Those steps need a way to work on one contact only |
| B. Save the post, then run `pnpm outreach` | Least code, but can also send other people's drafts and approved e-mails |
| C. A separate one-off pipeline | No change to existing code, but duplicates the rules and tracking, which would drift apart |

A was chosen because the e-mail must be tracked like any other, and running one link must not send anything else.

## Acceptance criteria
- [ ] A real post link goes from reading to a sent e-mail after approval. (Reading, drafting and review were run on a real link with sending disabled; a real send has not been run.)
- [x] Other drafts and pending e-mails are unchanged after a direct-link run.
- [x] Skip, block and quit at review send nothing.
- [x] Each row of the FR-8 table behaves as written, and no run creates a second e-mail for a contact.
- [x] Posts rejected by a rule are not sent to the AI, except where the AI itself is the judge of remote work.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Links to anything but a single LinkedIn post, such as job listings, articles or profiles.
- Several links in one run.
- Overriding the job-offer, remote or repeat rules.

## Open questions
These were proposed, not asked for, so check them before approving:
- The table in FR-8, including reviewing an existing draft even if it was written from another post by the same address.
- A post without an address is still saved.
- Rule stops exit with code 0.

Checked while planning: a single post's page can be read, with its own selectors (see the plan). Only a group post has been checked.
