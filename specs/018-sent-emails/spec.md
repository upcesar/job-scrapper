# 018 – List the sent and failed e-mails

- **Status:** Implemented
- **Created:** 2026-12-07
- **Builds on:** [../010-sending/spec.md](../010-sending/spec.md), which records each sent or failed e-mail and added `--outbox`.

## Summary
`pnpm start --sent` lists the e-mails that were sent successfully and those that failed. `--success` or `--failed` narrows the list to one kind.

## Motivation
- `--outbox` shows only what is waiting, stuck or failed. Once an e-mail is sent it disappears from every list.
- To see what was sent, the user has to write SQL and run it with `pnpm sql`.

## User scenarios
- **Given** two successful e-mails and one failed, **when** the user runs `pnpm start --sent`, **then** all three are listed, followed by `3 e-mails: 2 sent, 1 failed.`
- **Given** the same data, **when** the user runs `--sent --success`, **then** only the two successful ones are listed, followed by `2 sent e-mails.`
- **Given** the same data, **when** the user runs `--sent --failed`, **then** only the failed one is listed with its error, followed by `1 failed e-mail.`
- **Given** nothing to list, **then** one line says so and the exit code is 0.
- **Given** e-mails that are drafts, waiting, stuck or cancelled, **then** none of them is listed or counted.
- **Given** a stuck e-mail settled with `--outbox-resolve <id> sent`, **then** it counts as successful.
- **Given** a failed e-mail re-queued with `--outbox-resolve <id> retry`, **then** it is no longer listed as failed.
- **Given** a contact who was e-mailed and later marked `replied` or `do_not_contact`, **then** the e-mail is still listed.
- **Given** `--success` with `--failed`, either of them without `--sent`, or `--sent success` without the dashes, **then** the command fails with the usage line.

## What each kind means
| Kind | Outbox status | Meaning |
|------|---------------|---------|
| success | `sent` | The mail server accepted the e-mail |
| failed | `failed` | The server rejected it, or three temporary failures used up its attempts |

An e-mail the server accepted and that **bounced later** still counts as success: the app does not read the mailbox.

## The output
```
#1    2026-11-19 19:30 #12   success anna@acme.io                         Senior .NET Software Engineer, Contract
#2    2026-11-19 19:31 #7    failed  jobs@example.com                     Senior .NET Backend Engineer, independen 550 5.1.1 No such user
2 e-mails: 1 sent, 1 failed.
```

| Column | Content |
|--------|---------|
| 1 | The e-mail's outbox id, as `--outbox` shows it |
| 2 | UTC, `YYYY-MM-DD HH:MM`. Success: when it was sent. Failed: when it was last due, as `--outbox` shows it |
| 3 | The contact's id, which `--contact` takes |
| 4 | `success` or `failed` |
| 5 | The address |
| 6 | The subject, cut to 40 characters |
| 7 | Failed only: the last error |

## Requirements
- **FR-1:** `--sent` is a command. Like the others, it cannot be combined with a second command.
- **FR-2:** `--success` and `--failed` are modifiers of `--sent`. With neither, both kinds are listed.
- **FR-3:** Only outbox rows with status `sent` or `failed` are listed.
- **FR-4:** Rows are ordered by the time in column 2, oldest first. Rows with the same time are ordered by outbox id.
- **FR-5:** Each row is printed on one line with the columns above. An address longer than its column is printed whole, and so is the error.
- **FR-6:** The output ends with a total. A count of one is written `1 sent e-mail.`, `1 failed e-mail.` or `1 e-mail: …`.

| Command | Total | With nothing to list |
|---------|-------|----------------------|
| `--sent` | `{n} e-mails: {s} sent, {f} failed.` | `No e-mail sent or failed yet.` |
| `--sent --success` | `{n} sent e-mails.` | `No e-mail sent yet.` |
| `--sent --failed` | `{n} failed e-mails.` | `No failed e-mail.` |

- **FR-7:** `--success` with `--failed`, either without `--sent`, or any other word given to `--sent` is an error with `Usage: pnpm start --sent [--success|--failed]`.
- **FR-8:** The command sends nothing and changes no record. It needs no `.env` setting.
- **FR-9:** `--help` and the README list the three forms.

## Acceptance criteria
- [x] `--sent` lists successful and failed e-mails with the columns above, then the combined total.
- [x] `--success` and `--failed` each list only their kind, with their own total.
- [x] Failed lines end with the last error.
- [x] The rows are ordered by time, oldest first, even when their ids are in another order.
- [x] Rows with any other status are neither listed nor counted.
- [x] Totals are singular for exactly one e-mail.
- [x] With nothing to list, only that form's message is printed and the exit code is 0.
- [x] The misuses in FR-7 fail with the usage line, and `--sent` with another command fails with the existing one-command error.
- [x] `--help` and the README list the three forms.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- The per-contact count (`--contacts --sent-mails`). It will have its own spec.
- Detecting bounces that arrive after the server accepted an e-mail.
- Recording the time an e-mail failed, which would need a database change.
- Filtering by date, address or company, and counts per day.
- Showing the e-mail's text or the contact's name or current status.
- Local time, paging, or JSON/CSV output.

## Open questions
None blocking. These choices were made without being asked for, so check them before approving:
- "Success" is the flag `--success`, with dashes like `--failed`.
- "All" means success and failed, not drafts or waiting e-mails.
- A failed row's time is when it was last due, because the failure time is not stored.
- Every row is listed, with no limit. On 2026-12-07 there were 188 successful and no failed e-mails.
