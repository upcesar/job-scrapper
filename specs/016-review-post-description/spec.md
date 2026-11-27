# 016 – Show the post description in review

- **Status:** Implemented
- **Created:** 2026-11-26
- **Builds on:** [../009-ai-drafts/spec.md](../009-ai-drafts/spec.md) (`--review`) and [../014-post-detail/spec.md](../014-post-detail/spec.md), which already prints a post's full text.

## Summary
`pnpm start --review` shows the full description of the post under its `post #<id>` line (or its link), then a separation line, then the draft. The user can compare the e-mail with what the recruiter asked for before approving it.

## Motivation
- The review screen names the post only by link or id. To check that the draft answers the post, the user has to open the link, or quit review and run `--post <id>`.
- Approval is the last check before an e-mail goes out, so the post should be on the same screen.

## User scenarios
- **Given** a draft whose contact has one post, **when** it is shown in review, **then** the post's full text appears between the post line and the subject, followed by a separation line.
- **Given** a draft whose contact has two posts, **when** it is shown, **then** each post line is followed by that post's own text, and one separation line comes after the last text.
- **Given** a draft with warnings, **when** it is shown, **then** the warnings appear below the separation line, next to the e-mail they are about.
- **Given** the user edits a draft, **when** the screen is shown again, **then** the post text is there again, and the editor file held only the e-mail.

## The output
```
────────────────────────────────────────────────────────────────────────────────
Draft 1 of 1 → jobs@acme.io (Acme team) [en]
  post #302

Hiring: Senior .NET Developer for a state contract.
Location: Albany, NY (hybrid). 12+ months, C#, ASP.NET Core, SQL Server.
Send your resume to jobs@acme.io

────────────────────────────────────────────────────────────────────────────────
! <warning, when there is one>

Subject: Senior .NET Developer, state contract

Hi Acme team,
...
```

Without warnings or a problem notice, one blank line separates the separation line from the subject.

## Requirements
- **FR-1:** For every post listed on the review screen, the post line stays as it is today (the link, or `post #<id>` when there is none) and is followed by a blank line and the post's full text.
- **FR-2:** The text is printed exactly as stored, line breaks and e-mail addresses included, with no shortening, the same as `--post` (spec 014).
- **FR-3:** After the last post's text come a blank line and one separation line, the same 80-character `─` line that already opens each draft.
- **FR-4:** Style warnings and the notice after a failed edit or approval move below the separation line, above the subject.
- **FR-5:** The post text is for reading only. It is not part of the editor file, the stored draft or the e-mail that is sent.
- **FR-6:** The prompt and its answers (approve, edit, skip, never, quit) do not change.
- **FR-7:** Showing the text only reads the local database. No AI call and no new setting.

## Acceptance criteria
- [x] A draft with one post shows, in order: the draft header, the post line, the full text, the separation line, the subject and the body.
- [x] A draft with two posts shows each text under its own post line, with a single separation line after the last one.
- [x] A multi-line post is printed with its line breaks, in full.
- [x] Warnings and notices appear between the separation line and the subject.
- [x] After `e`, the editor file contains no post text, and the redrawn screen shows it again.
- [x] The review screen layout has a unit test.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- `--contact`, `--outbox` and `--approve-all`. Their output does not change.
- Re-wrapping, shortening, paging or highlighting the post text.
- Showing the post's author, date or numbers. `--post <id>` covers them.

## Open questions
- None.
