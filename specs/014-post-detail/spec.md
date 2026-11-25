# 014 – Show one post in detail

- **Status:** Implemented
- **Created:** 2026-11-25
- **Builds on:** [../013-contact-posts-table/spec.md](../013-contact-posts-table/spec.md), whose table now shows each post's id, and [../012-contact-by-email/spec.md](../012-contact-by-email/spec.md).

## Summary
`pnpm start --post <id>` prints everything stored about one post: who wrote it, when, its numbers, its language and job-offer verdict, the contacts found in it, and its full text. It is the next step after `--contact <id|email> --posts`, which lists posts with only their first five words.

## Motivation
- The table in spec 013 is deliberately short. To answer a recruiter's reply ("which role was that?") the user needs the whole description: the stack, the rate wording, the location, the client.
- Today the only way to read a stored post is `--saved-data`, which lists every post, or an ad hoc `pnpm sql` query.

## User scenarios
- **Given** the table of `--contact 109 --posts` shows post id 178, **when** the user runs `pnpm start --post 178`, **then** the post's details and full text are printed.
- **Given** a post that was found with an e-mail address that belongs to two stored contacts, **when** its detail is printed, **then** both contacts are listed.
- **Given** a post no contact is linked to, **when** its detail is printed, **then** the contacts line says `none`.
- **Given** an id no post has, **when** `--post 99999` runs, **then** nothing is printed except the error `Post not found.`, and the exit code is 1.
- **Given** no argument or an argument that is not a positive whole number (`--post abc`, `--post 0`), **when** the command runs, **then** it exits with code 1 and prints `Usage: pnpm start --post <id>`.
- **Given** a field the post does not have (no author name, no date, no link), **when** its detail is printed, **then** that field shows `-` (the date shows `unknown`), and the layout does not change.

## The output
```
post:       178
author:     Sujit Sharma
headline:   Talent Acquisition at Excellent Pro Group
author url: https://www.linkedin.com/in/sujit-sharma
post url:   https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000000
posted:     2026-11-24
reactions:  3
comments:   1
reposts:    0
language:   en
job offer:  yes (hiring, contract, remote)
contacts:
  109 - Sujit Sharma - sujit@acme.io

Hiring: .NET developer for our team in Austin. Location: Remote.
Contract, 6 months, C#, ASP.NET Core, Azure...
```

- **Header block:** one `label: value` line per field, in the order above, with the values aligned in one column. Labels are lower case.
- **posted:** the day in UTC, `YYYY-MM-DD`, or `unknown`.
- **job offer:** `yes` or `no`, then the signals the job-offer rule found, comma separated, in parentheses. With no signals the parentheses are left out.
- **contacts:** `contacts: none` on one line when no contact is linked. Otherwise `contacts:` stands alone and each contact follows on its own indented line as `{id} - {name} - {email}`, ordered by contact id, with `-` for a missing name.
- **Text:** a blank line, then the post's full body exactly as stored, line breaks included.

## Requirements
- **FR-1:** `--post` is a command (one per run, like `--contact`), taking one argument: the post's id in the database, a positive whole number. The existing check that rejects two commands and unknown options stays as it is. `--post` and the modifier `--posts` are different flags: `--posts` still works only with `--contact`.
- **FR-2:** The id is the stored post id shown in the `post id` column of spec 013's table. It is not the LinkedIn external id.
- **FR-3:** The output is the one above: the header block, the contacts, then the full text. Nothing else is printed to standard output. Logs stay on standard error.
- **FR-4:** `PostRepository` gains `findById(id): Promise<StoredPost | null>`. The contacts linked to the post are read through the repository that owns the links (`ContactRepository`), so the post repository does not learn about contacts. The use case that joins the two sits in `application/` and is covered by a unit test with fakes.
- **FR-5:** Missing values print `-`, and a missing date prints `unknown`, so the layout never changes shape.
- **FR-6:** An unknown id is an error: `Post not found.`, exit code 1, nothing printed before it.
- **FR-7:** The command only reads. It needs no `.env` setting.
- **FR-8:** The text is printed unchanged, including any e-mail address in it, because the command only reads the local database and sends nothing anywhere.
- **FR-9:** `--help`, the README command list and the spec index list the new command.

## Acceptance criteria
- [x] `--post <id>` prints the header block, the contacts and the full text in that layout, for a post that has all its fields.
- [x] A post without author, headline, links or date prints `-` (and `unknown` for the date) in those lines, in the same layout.
- [x] A post with two linked contacts lists both, ordered by contact id; a post with none prints `contacts: none`.
- [x] The id in the `post id` column of `--contact <id|email> --posts` works as the argument of `--post`.
- [x] An unknown id prints `Post not found.` and exits with code 1.
- [x] A missing, non-numeric, zero or negative argument prints `Usage: pnpm start --post <id>` and exits with code 1.
- [x] The full body is printed as stored, with its line breaks.
- [x] `--post 5 --contact 3` fails with the existing "one command per run" error.
- [x] `findById` has a repository test (found, not found), and the output formatting has a unit test.
- [x] `--help` and the README show `--post <id>`.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Editing or deleting a post. `--remove-duplicates` and `--remove-non-job-offers` stay the only ways to delete.
- Looking a post up by its LinkedIn external id, its URL or its text. `--saved-data` and `pnpm sql` cover searching.
- Showing the contacts' status, history or e-mails. `--contact` and `--outbox` do that.
- Opening the post's link in the browser.
- JSON output or paging a very long text.

## Open questions
- The stored `captured_at` (when the post was saved) is not part of the `Post` object today. Should the detail show it as a `captured:` line? It would need the repository to return it with the post. I left it out of the layout above.
- Should `--post` also show the outbox e-mails written for this post's contacts? I left it out to keep the command to one post. Say if you want a short `e-mails:` section.
