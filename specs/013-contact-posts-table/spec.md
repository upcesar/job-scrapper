# 013 – List a contact's posts as a table

- **Status:** Implemented
- **Created:** 2026-11-25
- **Builds on:** [../012-contact-by-email/spec.md](../012-contact-by-email/spec.md), which lets `--contact` find a contact by id or e-mail address.

## Summary
`pnpm start --contact <id|email> --posts` prints the contact on one line, how many posts it was found in, and a table with one row per post: the post's id, its date and the first ten words of its text.

## Motivation
- `--contact` shows the posts only as links (or `post #178` when there is no link). To remember what a recruiter actually asked for, the user has to open each link in LinkedIn.
- A short line per post, under the contact, is enough to tell "the Austin .NET role" from "the Mumbai contract" without leaving the terminal.

## User scenarios
- **Given** contact 109 appears in two saved posts, **when** the user runs `pnpm start --contact 109 --posts`, **then** the contact line, `2 Posts:` and a table of two rows are printed.
- **Given** the same contact, **when** the user runs `pnpm start --contact Anna@Acme.io --posts`, **then** the output is the same, because the address is found as in spec 012.
- **Given** a contact with one post, **when** `--posts` is used, **then** the count line reads `1 Post:`.
- **Given** `--contact 109` without `--posts`, **when** it runs, **then** the output is exactly what it is today.
- **Given** `--posts` without `--contact`, **when** the command runs, **then** it exits with code 1 and prints the usage line.
- **Given** a post with no date, **when** the table is printed, **then** its date cell says `unknown`. **Given** a contact with no name, **then** the contact line shows `-` in its place.
- **Given** a post of ten words or fewer, **when** the table is printed, **then** the description is the whole text, with no `...`.
- **Given** a contact that exists but has no stored post (its posts were deleted), **when** `--posts` is used, **then** the contact line is printed, then a blank line and `No post found`, with no count line and no table.
- **Given** an id or an address that no contact has, **when** `--posts` is used, **then** nothing is printed except the error `Contact not found.`, and the exit code is 1.

## The output
```
contact: 109 - Sujit Sharma - sujit@acme.io

2 Posts:
| post id | post date  | post description                                                         |
|---------|------------|--------------------------------------------------------------------------|
| 178     | 2026-11-20 | We are hiring a senior who can deliver with quality...                   |
| 151     | 2026-11-12 | Hiring: .NET developer for our top-notch projects willing for changes... |
```

- **Contact line:** `contact: {id} - {name} - {email}`. The id is the one `--contact` and `--mark` take. A contact with no name shows `-` as its name.
- **Blank line**, then the count line: `{n} Post:` when n is 1, `{n} Posts:` otherwise.
- **Table:** a header row (`post id`, `post date`, `post description`), a separator row of dashes, then one row per post. Each column is as wide as its longest cell, so the bars line up.
- **post id:** the post's id in the database, the same one `--post <id>` takes (spec 014). It is the leftmost column.
- **post date:** the day the post was published in UTC, `YYYY-MM-DD`, or `unknown`.
- **post description:** the first ten words of the post, whitespace collapsed to single spaces. `...` is added only when the post has more than ten words.
- **No post:** when the contact has no stored post, the count line and table are replaced by the single line `No post found`.
- **No contact:** when the id or address matches no contact, nothing above is printed. The command fails with `Contact not found.` and exit code 1.
- Rows are ordered by post date, newest first; posts without a date come last.

## Requirements
- **FR-1:** `--posts` is a modifier of `--contact`, like `--headed` is a modifier of capture. It takes no value. It does not change what `--contact` accepts as its first argument.
- **FR-2:** With `--posts`, the command prints the output above and nothing else: no status line and no history. Without it, `--contact` is unchanged.
- **FR-3:** `--posts` is accepted only together with `--contact`. Used alone or with another command it is an error with the usage line `Usage: pnpm start --contact <id|email> --posts`. The existing check that rejects unknown options and two commands stays as it is.
- **FR-4:** The description is built from the post body: split on whitespace, take the first ten words, join with one space, and append `...` only if words were left out. The capture log's four-word preview uses the same helper with a different word count and always ends with `...`.
- **FR-5:** Dates use the stored `postedAt` in UTC, formatted as in the capture log (`YYYY-MM-DD`, `unknown` when empty).
- **FR-6:** The count is the number of rows in the table. The word is singular for exactly one post. With no post, the output is the contact line, a blank line and `No post found`.
- **FR-6a:** With `--posts`, a contact that does not exist in the database is an error: `Contact not found.`, exit code 1, nothing printed before it. Without `--posts`, `--contact` keeps the messages of spec 012.
- **FR-7:** The command only reads. It needs no `.env` setting.
- **FR-8:** `--help` and the README list the new form.
- **FR-9:** The table's leftmost column is `post id`, the stored post's id, so the user can pass it to `--post` (spec 014). Column widths, the separator row and the ordering follow the same rules as for the other columns.

## Acceptance criteria
- [x] `--contact <id> --posts` prints the contact line, a blank line, the count line, the header, the separator and one row per linked post, in that layout.
- [x] `--contact <address> --posts` prints the same, whatever the letter case of the address.
- [x] The count line says `1 Post:` for one post and `N Posts:` otherwise.
- [x] A contact with no post prints the contact line, a blank line and `No post found`, with no count line and no table.
- [x] An id or address with no contact prints `Contact not found.` and exits with code 1.
- [x] The description is the first ten words, ends with `...` only when the post has more than ten words, and a shorter post is shown whole.
- [x] A missing date shows `unknown`, and a missing name shows `-` in the contact line.
- [x] Column widths follow the longest cell, and the separator row matches them.
- [x] Rows are ordered newest first, undated last.
- [x] `--contact <id>` without `--posts` prints exactly the same text as before.
- [x] `--posts` alone, or with another command, fails with exit code 1 and the usage line.
- [x] The table's leftmost column is `post id` and shows the same id `--post <id>` takes; the other columns and the ordering are unchanged.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Showing the full post text, its link or its author. The link stays in `--contact` without `--posts`.
- The contact's status and history. They stay in `--contact` without `--posts`.
- Paging, sorting options, or JSON/CSV output.
- Listing the posts of every contact at once.
- `--posts` for `--mark` or any other command.

## Open questions
- `Contact not found.` applies only with `--posts`. Plain `--contact` keeps `No contact with id 5.` / `No contact with e-mail ...` from spec 012. If you want one message for both, say so and I will change both commands.
- I read "`--posts` along with the id or e-mail" as `--contact <id|email> --posts`. If you meant a separate command, `pnpm start --posts <id|email>`, say so and I will change FR-1 and FR-3.
- I read `Post(s)` as "singular for one, plural otherwise" (`1 Post:`, `2 Posts:`). If you want the literal text `Post(s):` on every output, say so.
