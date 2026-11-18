# 008 – Contacts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create one contact per e-mail address found in the saved job offers, with a status the user can list and change, and a history of every change.

**Architecture:**
- **Domain:** address extraction (`extractEmails`) and the `Contact` entity with its transition table. Both are pure.
- **Application:** two use cases, `SyncContacts` and `MarkContact`, behind a new `ContactRepository` port.
- **Infrastructure:** `SqliteContactRepository` stores contacts in new tables in `data/posts.db`.
- **`main.ts`:** wires four new flags.

**Tech Stack:** TypeScript ESM, `node:sqlite`, `node:test`, tsx. No new dependencies.

**Spec:** [spec.md](spec.md). Overall design: [design.md](design.md).

## Global Constraints
- **Constitution:** `domain` has no imports outside `domain`; `application` imports only `domain`; `infrastructure` folders don't import each other; `main.ts` is the only composition root.
- **Done means** `npm run typecheck` and `npm test` both pass.
- **Statuses** are exactly: `new`, `drafted`, `queued`, `emailed`, `replied`, `interview`, `rejected`, `skipped`, `closed`, `do_not_contact`.
- **Timestamps** are stored as ISO 8601 strings (`toISOString()`), like `posts.captured_at`.
- **Commits** have a one-line message and **no** `Co-Authored-By` line (user preference).
- **No scraped data or real addresses** in tests. Use invented examples such as `jobs@acme.io`.

## Review Focus
1. **Trailing punctuation.** `jobs@acme.io.` or `(jobs@acme.io)` at the end of a sentence gives `jobs@acme.io`. Covered in Task 1.
2. **Styled Unicode and upper case.** `𝐉𝐨𝐛𝐬@𝐀𝐜𝐦𝐞.𝐢𝐨` and `Jobs@Acme.IO` both give `jobs@acme.io`. Covered in Task 1.
3. **Same address in two posts.** The second post is linked to the existing contact, not turned into a new one. Different case still means the same address. Covered in Tasks 3 and 4.
4. **Sync run twice, and a contact marked `do_not_contact` earlier.** No duplicates, `created: 0`, and the status stays `do_not_contact`. Covered in Task 4.
5. **Bad `--mark` input:** an unknown id, an unknown status, or a move the table forbids. The run fails with a clear message, exits 1, and writes nothing. Covered in Tasks 5 and 7.
6. **Two commands in one run,** e.g. `--sync-contacts --prepare`. The run stops with an error before doing anything, instead of silently running only the first. Covered in Tasks 6 and 7.

---

### Task 1: Extract e-mail addresses from a post

**Files:**
- Create: `src/domain/extractEmails.ts`
- Test: `src/domain/extractEmails.test.ts`

**Interfaces:**
- Produces: `extractEmails(body: string): string[]`, which returns lowercase addresses with duplicates removed, in the order they appear.

- [ ] **Step 1: Write the failing tests** in `src/domain/extractEmails.test.ts`:
  - `finds an address`: `extractEmails("Send your CV to jobs@acme.io today")` → `["jobs@acme.io"]`
  - `strips trailing punctuation`: `"Email jobs@acme.io."` → `["jobs@acme.io"]`, and `"(jobs@acme.io)"` → `["jobs@acme.io"]`
  - `normalises styled unicode and case`: `"𝐉𝐨𝐛𝐬@𝐀𝐜𝐦𝐞.𝐢𝐨"` → `["jobs@acme.io"]`, and `"Jobs@Acme.IO"` → `["jobs@acme.io"]`
  - `keeps order and removes duplicates`: `"a@x.com, b@y.org, A@x.com"` → `["a@x.com", "b@y.org"]`
  - `skips no-reply addresses`: `"noreply@acme.io no-reply@acme.io hr@acme.io"` → `["hr@acme.io"]`
  - `skips image file names`: `"logo@2x.png banner@3x.jpg hr@acme.io"` → `["hr@acme.io"]`
  - `returns nothing without an address`: `"Remote .NET contract, DM me"` → `[]`

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because `./extractEmails.js` can't be found.

- [ ] **Step 3: Implement `extractEmails(body: string): string[]`**
  - Normalise with `body.normalize("NFKC").toLowerCase()`.
  - Match with `/[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/g`. The domain part has no trailing dot, so `.` at the end of a sentence is excluded.
  - Drop a match whose local part matches `/^no-?reply$/` or whose last label is one of `png|jpg|jpeg|gif|svg|webp`.
  - Remove duplicates with a `Set`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Check against the real database**
  Run (one line, PowerShell or bash):
  `npx tsx -e "import {DatabaseSync} from 'node:sqlite'; import {extractEmails} from './src/domain/extractEmails.ts'; const rows=new DatabaseSync('data/posts.db',{readOnly:true}).prepare('SELECT id, job_signals, body FROM posts').all(); const a=rows.filter(r=>extractEmails(r.body).length>0); console.log(a.length, 'of', rows.length); for (const r of rows) if ((extractEmails(r.body).length>0) !== r.job_signals.includes('email')) console.log('#'+r.id, extractEmails(r.body));"`
  - Expected: about `62 of 91`.
  - Every listed post shows a disagreement with the `email` signal. Read each one. A miss inside a real address is a bug: fix the regex and add a test. An address the signal pattern misses is fine. Write down the final count and the explained differences for the README in Task 6.

- [ ] **Step 6: Commit**
  `git add src/domain/extractEmails.ts src/domain/extractEmails.test.ts && git commit -m "Extract e-mail addresses from post text"`

---

### Task 2: Contact entity and status transitions

**Files:**
- Create: `src/domain/Contact.ts`
- Test: `src/domain/Contact.test.ts`

**Interfaces:**
- Produces:
  - `CONTACT_STATUSES`: a readonly tuple of the 10 statuses in Global Constraints, in that order.
  - `type ContactStatus = (typeof CONTACT_STATUSES)[number]`
  - `isContactStatus(value: string): value is ContactStatus`
  - `canMove(from: ContactStatus, to: ContactStatus): boolean`
  - `class Contact` with `readonly email: string`, `readonly name: string | null`, `readonly status: ContactStatus`
    - `static create(props: { email: string; name?: string | null; status?: ContactStatus }): Contact`
    - `moveTo(to: ContactStatus): Contact`

- [ ] **Step 1: Write the failing tests** in `src/domain/Contact.test.ts`:
  - `a new contact starts as new, with a trimmed lowercase address`: `Contact.create({ email: " Jobs@Acme.io ", name: "Jane" })` has `email === "jobs@acme.io"`, `status === "new"` and `name === "Jane"`.
  - `rejects an invalid address`: `Contact.create({ email: "not-an-email" })` throws `/Invalid e-mail address/`.
  - `follows the transition table`: in a loop over the spec's table, every listed move gives `canMove(from, to) === true`. Pick three moves that are not listed and check they are `false`: `new → replied`, `emailed → new`, `closed → emailed`.
  - `do_not_contact is final`: `canMove("do_not_contact", s)` is `false` for every `s` in `CONTACT_STATUSES`.
  - `moveTo returns a new contact and keeps the original`: `c.moveTo("emailed").status === "emailed"`, while `c.status === "new"`.
  - `moveTo rejects a forbidden move`: `Contact.create({ email: "a@b.io" }).moveTo("replied")` throws `"Cannot move a contact from new to replied."`.
  - `isContactStatus`: `isContactStatus("emailed") === true` and `isContactStatus("spam") === false`.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because `./Contact.js` can't be found.

- [ ] **Step 3: Implement `src/domain/Contact.ts`**
  - Store the transitions as a `Record<ContactStatus, readonly ContactStatus[]>` holding exactly the spec's table.
  - `create` trims and lowercases the address, then validates it with `/^[^@\s]+@[^@\s]+\.[^@\s]+$/`. If invalid, throw `` `Invalid e-mail address: ${email}` ``.
  - Use a private constructor and `readonly` fields, the same pattern as `Post`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/domain/Contact.ts src/domain/Contact.test.ts && git commit -m "Add the contact entity and its status transitions"`

---

### Task 3: Contact storage in SQLite

**Files:**
- Create: `src/application/ContactRepository.ts`
- Modify: `src/application/PostRepository.ts`. Add `StoredPost` and `findAllWithIds`.
- Modify: `src/infrastructure/persistence/SqlitePostRepository.ts`. Implement `findAllWithIds`.
- Modify: `src/application/CapturePosts.test.ts`. Add `async findAllWithIds() { return []; }` to `fakeRepository()` so the fake still satisfies the port.
- Create: `src/infrastructure/persistence/SqliteContactRepository.ts`
- Test: `src/infrastructure/persistence/SqliteContactRepository.test.ts`

**Interfaces:**
- Consumes: `Contact` and `ContactStatus` (Task 2), `Post`.
- Produces, in `src/application/ContactRepository.ts`:
  ```ts
  export type LinkResult = "created" | "linked" | "known";
  export interface ContactPostRef { id: number; url: string | null }
  export interface ContactEvent { from: ContactStatus | null; to: ContactStatus; note: string | null; at: Date }
  export interface StoredContact { id: number; contact: Contact; posts: ContactPostRef[]; updatedAt: Date }
  /** Port: where contacts and their history are stored. */
  export interface ContactRepository {
    /** Creates the contact if its address is new; links the post either way. */
    link(contact: Contact, postId: number, at: Date): Promise<LinkResult>;
    /** Ordered by id; filtered by status when given. */
    findAll(status?: ContactStatus): Promise<StoredContact[]>;
    findById(id: number): Promise<StoredContact | null>;
    /** Oldest first. */
    history(id: number): Promise<ContactEvent[]>;
    /** Throws `Contact ${id} is not ${from}.` and writes nothing when the stored status differs. */
    changeStatus(id: number, from: ContactStatus, to: ContactStatus, note: string | null, at: Date): Promise<void>;
  }
  ```
  - In `PostRepository.ts`: `export interface StoredPost { id: number; post: Post }` and `findAllWithIds(): Promise<StoredPost[]>`, ordered by id ascending (oldest first).
  - `class SqliteContactRepository implements ContactRepository`, with `constructor(path: string)`.

- [ ] **Step 1: Write the failing tests** in `SqliteContactRepository.test.ts`
  - Each test makes a temporary database: `join(mkdtempSync(join(tmpdir(), "contacts-")), "posts.db")`. First create a `SqlitePostRepository` on that path and save one or two invented job posts. Then create a `SqliteContactRepository` on the same path. Two `:memory:` connections can't share tables, which is why a file is used.
  - Tests:
    - `link creates a contact, links the post and records the creation`: `link(Contact.create({ email: "jobs@acme.io", name: "Jane" }), 1, at)` returns `"created"`. Then `findById(1)` has `contact.status === "new"` and `posts` deep-equals `[{ id: 1, url: <post 1's url> }]`. `history(1)` deep-equals `[{ from: null, to: "new", note: "from post #1", at }]`.
    - `the same address from another post is linked to the same contact`: linking `Contact.create({ email: "JOBS@acme.io" })` with post 2 returns `"linked"`. `findAll()` has length 1 and its `posts` ids are `[1, 2]`.
    - `linking the same post again changes nothing`: the second `link(..., 1, ...)` returns `"known"`, and `history(1)` still has length 1.
    - `linking keeps the stored status`: after `changeStatus(1, "new", "do_not_contact", null, at)`, `link(...)` with post 2 returns `"linked"`, and `findById(1)!.contact.status === "do_not_contact"`.
    - `changeStatus updates the status and appends an event`: `changeStatus(1, "new", "emailed", "sent by hand", at2)`. Then the status is `"emailed"`, `updatedAt` equals `at2`, and the last `history(1)` item deep-equals `{ from: "new", to: "emailed", note: "sent by hand", at: at2 }`.
    - `changeStatus from a stale status throws and writes nothing`: `changeStatus(1, "drafted", "queued", null, at)` rejects with `"Contact 1 is not drafted."`, and `history(1)` length is unchanged.
    - `findAll filters by status`: with two contacts, one of them marked `emailed`, `findAll("emailed")` returns only that one.
    - `findById returns null for an unknown id`
    - `findAllWithIds lists posts oldest first`, on `SqlitePostRepository`: ids are `[1, 2]` and `post.externalId` matches what was saved.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement the port, `findAllWithIds` and `SqliteContactRepository`**
  - The constructor runs `mkdirSync(dirname(path), { recursive: true })` when the path isn't `:memory:`, the same as `SqlitePostRepository`, then creates the tables:
  ```sql
  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT,
    status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS contact_posts (
    contact_id INTEGER NOT NULL REFERENCES contacts(id), post_id INTEGER NOT NULL,
    PRIMARY KEY (contact_id, post_id));
  CREATE TABLE IF NOT EXISTS contact_events (
    id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id),
    from_status TEXT, to_status TEXT NOT NULL, note TEXT, at TEXT NOT NULL);
  ```
  - `link` runs one `BEGIN … COMMIT` and rolls back on error, the same pattern as `save`:
    1. Look up the address.
    2. If it is new, insert the contact with `contact.status`, then the event `(null → status, "from post #<postId>")`.
    3. `INSERT OR IGNORE` into `contact_posts`.
    4. Return `"created"` for a new contact, otherwise `"linked"` if `changes > 0`, otherwise `"known"`.
  - `changeStatus` runs one transaction: `UPDATE contacts SET status = ?, updated_at = ? WHERE id = ? AND status = ?`. With 0 changes, roll back and throw. Otherwise insert the event.
  - `posts` for a contact: `SELECT p.id, p.post_url FROM contact_posts cp JOIN posts p ON p.id = cp.post_id WHERE cp.contact_id = ? ORDER BY p.id`. A post deleted later by `--remove-duplicates` drops out of the join, and that's fine.
  - Rebuild entities with `Contact.create({ email, name, status })`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test` and `npm run typecheck`. Expected: both PASS.

- [ ] **Step 5: Commit**
  `git add src/application src/infrastructure/persistence && git commit -m "Store contacts, their posts and status history in SQLite"`

---

### Task 4: SyncContacts use case

**Files:**
- Create: `src/application/SyncContacts.ts`
- Test: `src/application/SyncContacts.test.ts`

**Interfaces:**
- Consumes: `PostRepository.findAllWithIds`, `ContactRepository.link` (Task 3), `extractEmails` (Task 1), `Contact.create` (Task 2), `Logger`.
- Produces:
  ```ts
  export interface SyncContactsSummary { offers: number; withoutAddress: number; created: number; linked: number; known: number }
  export class SyncContacts {
    constructor(posts: PostRepository, contacts: ContactRepository, logger: Logger, now?: () => Date);
    execute(): Promise<SyncContactsSummary>;
  }
  ```

- [ ] **Step 1: Write the failing tests** in `src/application/SyncContacts.test.ts`
  - Use in-memory fakes, the same style as `CapturePosts.test.ts`.
    - The fake `PostRepository` returns given `StoredPost`s.
    - The fake `ContactRepository` keeps a `Map<email, { contact, postIds: Set<number> }>` and implements `link` with the same three results. The other methods throw `"not used"`.
    - Reuse a `fakeLogger()` like the one in `CapturePosts.test.ts`.
  - Tests:
    - `creates one contact per address, named after the post author`: post 1 by "Jane D." contains `jobs@acme.io`. The summary is `{ offers: 1, withoutAddress: 0, created: 1, linked: 0, known: 0 }`, and the fake holds `jobs@acme.io` with name `"Jane D."`.
    - `counts offers without an address`: a job offer with no address gives `withoutAddress: 1` and no contact.
    - `uses the first address in the post`: `"hr@acme.io or cv@acme.io"` creates only `hr@acme.io`.
    - `links a second post with the same address, in any case`: post 2 contains `JOBS@ACME.IO`, giving `{ created: 1, linked: 1 }`.
    - `running twice creates nothing new`: the second `execute()` gives `{ created: 0, linked: 0, known: 2 }` (2 = the posts with an address).
    - `ignores posts the job-offer rule rejects`: a legal-text post with an address doesn't count in `offers`, and no contact is created.
    - `logs the summary`: one `info` entry `"Contacts synced"` whose fields equal the summary.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement `SyncContacts.execute()`**
  For each stored post, oldest first:
  - Skip it unless `post.jobOffer.isJobOffer`.
  - Run `extractEmails(post.body)`. If there is no address, increase `withoutAddress` and log at `debug` `"Job offer without an e-mail address"` with `{ postId, author }`.
  - Otherwise call `link(Contact.create({ email: emails[0], name: post.authorName }), id, now())` and count the result.
  - At the end, log at `info` `"Contacts synced"` with the summary.
  - `now` defaults to `() => new Date()`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/application/SyncContacts.ts src/application/SyncContacts.test.ts && git commit -m "Create contacts from the addresses in saved job offers"`

---

### Task 5: MarkContact use case

**Files:**
- Create: `src/application/MarkContact.ts`
- Test: `src/application/MarkContact.test.ts`

**Interfaces:**
- Consumes: `ContactRepository.findById` and `changeStatus` (Task 3), `isContactStatus` and `Contact.moveTo` (Task 2), `Logger`.
- Produces:
  ```ts
  export interface MarkResult { id: number; email: string; from: ContactStatus; to: ContactStatus }
  export class MarkContact {
    constructor(contacts: ContactRepository, logger: Logger, now?: () => Date);
    /** `to` is raw CLI input and is validated here. */
    execute(id: number, to: string, note?: string): Promise<MarkResult>;
  }
  ```

- [ ] **Step 1: Write the failing tests** in `src/application/MarkContact.test.ts`
  - Use a fake `ContactRepository` holding one `StoredContact` with id 7, status `emailed` and address `jobs@acme.io`. It records calls to `changeStatus`.
  - Tests:
    - `moves an allowed status and records the note`: `execute(7, "replied", "call on Friday")` resolves to `{ id: 7, email: "jobs@acme.io", from: "emailed", to: "replied" }`, and `changeStatus` was called with `(7, "emailed", "replied", "call on Friday", now)`.
    - `rejects an unknown status`: `execute(7, "spam")` rejects with a message that starts `Unknown status "spam". Use one of:` and lists the statuses. `changeStatus` isn't called.
    - `rejects an unknown contact`: `execute(99, "replied")` rejects with `"No contact with id 99."`.
    - `rejects a forbidden move`: `execute(7, "new")` rejects with `"Cannot move a contact from emailed to new."`, and `changeStatus` isn't called.
    - `a missing note is stored as null`: `execute(7, "closed")` calls `changeStatus` with `note === null`.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because the module can't be found.

- [ ] **Step 3: Implement `MarkContact.execute`**
  The order is:
  1. Validate the status with `isContactStatus`.
  2. Run `findById`.
  3. Run `contact.moveTo(to)`, which throws on a forbidden move.
  4. Call `changeStatus(id, from, to, note ?? null, now())`.
  5. Log at `info` `"Contact marked"` with `{ id, from, to }`.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/application/MarkContact.ts src/application/MarkContact.test.ts && git commit -m "Let the user change a contact's status"`

---

### Task 6: One command per run

**Files:**
- Create: `src/cliArgs.ts`
- Test: `src/cliArgs.test.ts`

**Interfaces:**
- Produces:
  ```ts
  /** Flags that pick what a run does. Modifiers such as --headed are not commands. */
  export const COMMAND_FLAGS = ["--remove-duplicates", "--remove-non-job-offers", "--reclassify", "--saved-data",
    "--sync-contacts", "--contacts", "--contact", "--mark"] as const;
  export type CommandFlag = (typeof COMMAND_FLAGS)[number];
  /** The one command in args, or null for a capture run. Throws when two different commands are given. */
  export function pickCommand(args: readonly string[]): CommandFlag | null;
  /** The value `offset` places after `flag`, or undefined when it is missing or is itself a flag. */
  export function argAfter(args: readonly string[], flag: string, offset?: number): string | undefined;
  ```
  - Later phases add their flags (`--prepare`, `--review`, `--send`, `--outbox`, `--outbox-resolve`, `--test-email`) to `COMMAND_FLAGS`.

- [ ] **Step 1: Write the failing tests** in `src/cliArgs.test.ts`:
  - `no command means capture`: `pickCommand([])` → `null`, `pickCommand([".NET contracts"])` → `null`, `pickCommand(["--headed"])` → `null`.
  - `finds the one command among modifiers and values`: `pickCommand(["--headed", "--saved-data"])` → `"--saved-data"`, `pickCommand(["--mark", "3", "replied", "call Friday"])` → `"--mark"`.
  - `the same command twice is still one command`: `pickCommand(["--contacts", "--contacts"])` → `"--contacts"`.
  - `two commands stop the run`: `pickCommand(["--sync-contacts", "--saved-data"])` throws exactly `"Use one command per run, got: --sync-contacts, --saved-data. Run them one after another, or use npm run outreach."`.
  - `argAfter reads the values after a flag`: for `["--mark", "3", "replied"]`, `argAfter(args, "--mark")` → `"3"`, `argAfter(args, "--mark", 2)` → `"replied"`, `argAfter(args, "--mark", 3)` → `undefined`.
  - `argAfter ignores a following flag`: `argAfter(["--contacts", "--headed"], "--contacts")` → `undefined`.
  - `argAfter without the flag`: `argAfter(["--saved-data"], "--mark")` → `undefined`.

- [ ] **Step 2: Run them and confirm they fail**
  Run: `npm test`. Expected: FAIL, because `./cliArgs.js` can't be found.

- [ ] **Step 3: Implement `pickCommand` and `argAfter`**
  `pickCommand` collects the distinct `COMMAND_FLAGS` found in `args`, in the order they appear. With none it returns `null`, with one it returns it, and with two or more it throws the message above, listing the flags in that order.

- [ ] **Step 4: Run the tests and confirm they pass**
  Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/cliArgs.ts src/cliArgs.test.ts && git commit -m "Allow one command per run"`

---

### Task 7: CLI flags, outreach script, docs and a check on the real database

**Files:**
- Modify: `src/main.ts`
- Modify: `package.json`. Add the `outreach` script.
- Modify: `README.md`. Add the commands to Quick start, a short "Contacts" section, and the new files to the structure block.
- Modify: `specs/README.md`. Add the index row `| 008 | [Email outreach: contacts](008-email-outreach/spec.md) | Implemented |`.
- Modify: `specs/008-email-outreach/spec.md`. Set the status to Implemented and tick the acceptance criteria.

**Interfaces:**
- Consumes: `SqliteContactRepository` (Task 3), `SyncContacts` (Task 4), `MarkContact` (Task 5), `isContactStatus` (Task 2), `pickCommand` and `argAfter` (Task 6).

- [ ] **Step 1: Wire the flags in `main.ts`**
  Replace the `if / else if` chain on `args.includes(...)` with `switch (pickCommand(args))`. The existing commands keep their behaviour, and `null` runs the capture. `pickCommand` runs inside the existing `try`, so two commands are logged as an error with exit code 1 before anything runs. Build `new SqliteContactRepository(DB_PATH)` next to the post repository, then add these cases:
  - **`--sync-contacts`:** runs `new SyncContacts(repository, contacts, new ConsoleLogger("contacts", logLevel)).execute()`. The use case logs the summary itself.
  - **`--contacts [status]`:** takes the argument after the flag as a status filter, if present.
    - An unknown status throws `Unknown status "<x>". Use one of: …`, the same wording as `MarkContact`.
    - Prints one line per contact: id, status, address, name, number of posts, `updatedAt` date.
    - Ends with `N contacts.` Prints `No contacts yet. Run \`npm start -- --sync-contacts\`.` when there are none.
  - **`--contact <id>`:** prints the contact line, each post URL (or `post #<id>` when it has none), then each history event as `<date> <from ?? "—"> → <to> <note>`. An unknown id throws `No contact with id <id>.`.
  - **`--mark <id> <status> ["note"]`:** parses `id` with `Number()`. If it isn't a positive integer, throw `Usage: npm start -- --mark <id> <status> ["note"]`. Then call `MarkContact.execute` and print `Contact <id> <email>: <from> → <to>`.
  - Read values with `argAfter` from Task 6.
  - Errors reach the existing `catch`, which logs them and sets exit code 1. The keyword fallback (`args.find(a => !a.startsWith("--"))`) is only reached in the capture branch, so these values never become search keywords.
  - **The `outreach` script in `package.json`:** `"outreach": "tsx src/main.ts --sync-contacts && tsx src/main.ts --contacts new"`.
    - It syncs contacts, then lists the ones nobody has worked on yet.
    - `&&` stops the chain when a step fails, in both cmd and PowerShell.
    - Phases 009 and 010 extend it with `--prepare`, `--review` and `--send`.

- [ ] **Step 2: Verify on the real database**
  Run each of these:
  - **Typecheck:** `npm run typecheck`. Expected: no errors.
  - **Tests:** `npm test`. Expected: all pass.
  - **First sync:** `npm start -- --sync-contacts`. Expected: a `Contacts synced` log with `offers=91`. `withoutAddress` plus the posts with an address (the count from Task 1, step 5) equals 91.
  - **Second sync:** `npm start -- --sync-contacts`. Expected: `created=0 linked=0`.
  - **List:** `npm start -- --contacts`. Expected: every contact has status `new`.
  - **Mark:** `npm start -- --mark 1 skipped "test"`, then `npm start -- --contact 1`. Expected: the history shows `new → skipped test`.
  - **Two commands:** `npm start -- --sync-contacts --contacts`. Expected: `Use one command per run, got: --sync-contacts, --contacts. …`, exit code 1, and nothing synced.
  - **Outreach script:** `npm run outreach`. Expected: the sync log, then the list of `new` contacts.
  - **Bad status:** `npm start -- --mark 1 spam`. Expected: an error log, and exit code 1 (`echo $?` / `$LASTEXITCODE`).
  - **Forbidden move:** `npm start -- --mark 1 new`. Expected: `Cannot move a contact from skipped to new.`, exit code 1.
  - **Undo the test mark:** this phase has no undo command, so delete the test event directly:
    ```
    npx tsx -e "import {DatabaseSync} from 'node:sqlite'; const d=new DatabaseSync('data/posts.db'); d.exec(\"UPDATE contacts SET status='new' WHERE id=1; DELETE FROM contact_events WHERE contact_id=1 AND note='test'\")"
    ```

- [ ] **Step 3: Update `README.md`, `specs/README.md` and the spec**
  - The README "Contacts" section explains what a contact is, the four commands, the one-command-per-run rule, `npm run outreach` (also add it to the scripts table), the transition table (link to the spec, don't copy it), and the address count and differences recorded in Task 1, step 5.
  - Mark the spec as Implemented and tick its acceptance criteria.

- [ ] **Step 4: Commit**
  `git add src/main.ts package.json README.md specs && git commit -m "Add contact commands and the outreach script to the CLI"`
