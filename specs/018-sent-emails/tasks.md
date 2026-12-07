# 018 – Tasks

Plan: [plan.md](plan.md) · Spec: [spec.md](spec.md)

## Task 1: The `--sent` output

**Files:** create `src/domain/formatSentList.ts` and `src/domain/formatSentList.test.ts`.

**Produces:**
```ts
export type SentFilter = "all" | "success" | "failed";
export interface SentMail {
  id: number;
  contactId: number;
  to: string;
  subject: string;
  /** "sent" or "failed"; the caller passes no other status. */
  status: string;
  sentAt: Date | null;
  notBefore: Date;
  lastError: string | null;
}
/** The whole `--sent` output, without a trailing newline. Does not change the array it is given. */
export function formatSentList(mails: readonly SentMail[], filter: SentFilter): string;
```
`OutboxRow` already has these fields, so it can be passed as is. `filter` only chooses the total and the empty message; the rows given are all printed.

- [ ] **1.1 Write the failing tests** in `src/domain/formatSentList.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSentList, type SentMail } from "./formatSentList.js";

const mail = (over: Partial<SentMail>): SentMail => ({
  id: 1,
  contactId: 12,
  to: "anna@acme.io",
  subject: "Hello",
  status: "sent",
  sentAt: new Date("2026-11-19T19:30:31Z"),
  notBefore: new Date("2026-11-19T19:00:00Z"),
  lastError: null,
  ...over,
});
const failed = (over: Partial<SentMail>) => mail({ status: "failed", sentAt: null, lastError: "550 No such user", ...over });
const lines = (...mails: SentMail[]) => formatSentList(mails, "all").split("\n");

test("prints both kinds, oldest first, with the error on failed lines and a combined total", () => {
  const rejected = failed({
    id: 2,
    contactId: 7,
    to: "jobs@example.com",
    subject: "Senior .NET Backend Engineer, independent contractor",
    notBefore: new Date("2026-11-19T19:31:14Z"),
    lastError: "550 5.1.1 No such user",
  });
  const sent = mail({ subject: "Senior .NET Software Engineer, Contract Remote" });
  const given = [rejected, sent];

  assert.equal(
    formatSentList(given, "all"),
    [
      "#1    2026-11-19 19:30 #12   success anna@acme.io                         Senior .NET Software Engineer, Contract",
      "#2    2026-11-19 19:31 #7    failed  jobs@example.com                     Senior .NET Backend Engineer, independen 550 5.1.1 No such user",
      "2 e-mails: 1 sent, 1 failed.",
    ].join("\n"),
  );
  assert.deepEqual(given, [rejected, sent]);
});

test("a short subject is padded so the error lines up", () => {
  assert.ok(lines(failed({}))[0]!.endsWith(` ${"Hello".padEnd(40)} 550 No such user`));
});

test("orders by time, not id, and equal times by id", () => {
  const out = lines(
    mail({ id: 3, sentAt: new Date("2026-11-20T08:00:00Z") }),
    failed({ id: 9, notBefore: new Date("2026-11-19T08:00:00Z") }),
    mail({ id: 2, sentAt: new Date("2026-11-20T08:00:00Z") }),
  );
  assert.deepEqual(out.slice(0, 3).map((line) => line.split(" ")[0]), ["#9", "#2", "#3"]);
});

test("each form has its own total, singular for one", () => {
  const total = (mails: SentMail[], filter: "all" | "success" | "failed") => formatSentList(mails, filter).split("\n").at(-1);
  assert.equal(total([mail({})], "all"), "1 e-mail: 1 sent, 0 failed.");
  assert.equal(total([mail({})], "success"), "1 sent e-mail.");
  assert.equal(total([mail({}), mail({ id: 2 })], "success"), "2 sent e-mails.");
  assert.equal(total([failed({})], "failed"), "1 failed e-mail.");
  assert.equal(total([failed({}), failed({ id: 2 })], "failed"), "2 failed e-mails.");
});

test("each form has its own empty message", () => {
  assert.equal(formatSentList([], "all"), "No e-mail sent or failed yet.");
  assert.equal(formatSentList([], "success"), "No e-mail sent yet.");
  assert.equal(formatSentList([], "failed"), "No failed e-mail.");
});

test("a server error on several lines stays on one line", () => {
  const out = lines(failed({ lastError: "550-Mailbox unavailable\r\n550 try later" }));
  assert.equal(out.length, 2);
  assert.ok(out[0]!.endsWith(" 550-Mailbox unavailable 550 try later"));
});

test("a subject with line breaks or tabs stays on one line", () => {
  const out = lines(mail({ subject: "Senior\r\n.NET\tDeveloper" }));
  assert.equal(out.length, 2);
  assert.ok(out[0]!.endsWith(" Senior .NET Developer"));
});

test("a cut that ends in a space leaves no trailing space", () => {
  const [line] = lines(mail({ subject: `${"a".repeat(39)} tail` }));
  assert.ok(line!.endsWith(` ${"a".repeat(39)}`));
});

test("a sent row with no stored time says unknown and comes first", () => {
  const out = lines(mail({ id: 1 }), mail({ id: 2, sentAt: null }));
  assert.ok(out[0]!.startsWith("#2    unknown          #12"));
});

test("a long address is printed whole, then one space and the subject", () => {
  const to = "a.very.long.recruiter.name@subsidiary.example.com";
  assert.ok(lines(mail({ to }))[0]!.endsWith(` ${to} Hello`));
});

test("an emoji at the cut is kept whole", () => {
  const [line] = lines(mail({ subject: `${"a".repeat(39)}🚀 tail` }));
  assert.ok(line!.endsWith(`${"a".repeat(39)}🚀`));
});
```

- [ ] **1.2 Run them and see them fail:** `pnpm exec tsx --test src/domain/formatSentList.test.ts`. Expected: FAIL, the module `formatSentList.js` is not found.
- [ ] **1.3 Implement `formatSentList`** in `src/domain/formatSentList.ts`. Collapse whitespace runs in the subject and the error to one space. Cut the subject by code points (`Array.from`), not `slice` on the string. Trim the end of each line. The `unknown` cell is padded to 16, the width of a date and time.
- [ ] **1.4 Run them again.** Expected: 11 tests pass.
- [ ] **1.5 Commit:** `git add src/domain/formatSentList.ts src/domain/formatSentList.test.ts`, message `Format the list of sent and failed e-mails (spec 018)`.

## Task 2: The `--sent` command

**Files:** modify `src/cliArgs.ts`, `src/cliArgs.test.ts`, `src/main.ts`, `README.md`, `specs/README.md`, `specs/018-sent-emails/spec.md`.

**Consumes:** `formatSentList` and `SentFilter` from task 1, and `contacts.listOutbox`.

**Produces:** `export const SENT_USAGE = "Usage: pnpm start --sent [--success|--failed]";` in `src/cliArgs.ts`.

- [ ] **2.1 Write the failing tests** at the end of `src/cliArgs.test.ts`:

```ts
test("--sent takes --success or --failed (spec 018)", () => {
  assert.equal(pickCommand(["--sent"]), "--sent");
  assert.equal(pickCommand(["--sent", "--success"]), "--sent");
  assert.equal(pickCommand(["--failed", "--sent"]), "--sent");
  assert.throws(() => pickCommand(["--sent", "--outbox"]), { message: /one command per run/i });
});

test("misusing --sent or its modifiers prints the usage line (spec 018)", () => {
  const usage = { message: "Usage: pnpm start --sent [--success|--failed]" };
  for (const args of [
    ["--sent", "--success", "--failed"],
    ["--success"],
    ["--failed"],
    ["--outbox", "--failed"],
    ["--sent", "success"],
    ["--sent", "failed"],
  ]) {
    assert.throws(() => pickCommand(args), usage, args.join(" "));
  }
});
```

- [ ] **2.2 Run them and see them fail:** `pnpm exec tsx --test src/cliArgs.test.ts`. Expected: FAIL with `Unknown option --sent.`
- [ ] **2.3 Change `src/cliArgs.ts`:** add `--sent` to `COMMAND_FLAGS` after `--outbox-resolve`; add `--success` and `--failed` to `MODIFIER_FLAGS`; in `pickCommand`, throw `SENT_USAGE` when both modifiers are given, when either is given and the command is not `--sent`, or when the command is `--sent` and any argument does not start with `--`. Add to `HELP_TEXT` under the `--outbox-resolve` line: `pnpm start --sent [--success|--failed]` – `e-mails sent and failed, or only one kind`. The existing help test fails if a flag is missing from the help.
- [ ] **2.4 Add `case "--sent":`** to the switch in `src/main.ts`, after `--outbox-resolve`. The filter is `failed` with `--failed`, `success` with `--success`, otherwise `all`; the statuses for `listOutbox` are `["failed"]`, `["sent"]` and `["sent", "failed"]`. Print `formatSentList(rows, filter)` with `console.log`, importing it from `./domain/formatSentList.js`.
- [ ] **2.5 Run the checks:** `pnpm test` and `pnpm typecheck`. Expected: both pass.
- [ ] **2.6 Check on the real database:** run the three forms. Expected: the totals match `SELECT status, COUNT(*) FROM outbox WHERE status IN ('sent','failed') GROUP BY status`, run with `pnpm sql` from a temporary file outside the repo.
- [ ] **2.7 Update `README.md`:** add `pnpm start --sent [--success|--failed]` to the command list after `--outbox-resolve`; add a bullet after the `--outbox` one under "Send" describing the three forms, the columns, that times are UTC, that a failed row's time is when it was last due, and that a later bounce still shows as `success`; add `formatSentList.ts` (`The --sent list`) to the project layout under `domain/`.
- [ ] **2.8 Mark it done:** set the status to `Implemented` in `spec.md` and in `specs/README.md`, and tick the acceptance criteria and these tasks.
- [ ] **2.9 Commit** the files above and `specs/018-sent-emails/`, message `Add --sent to list sent and failed e-mails (spec 018)`.
