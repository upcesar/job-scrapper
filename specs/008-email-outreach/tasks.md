# 008 – Tasks

Plan: [plan.md](plan.md). The plan holds the tests and interfaces for each task.

- [x] 1. Extract e-mail addresses from a post (`src/domain/extractEmails.ts`)
- [x] 2. Contact entity and status transitions (`src/domain/Contact.ts`)
- [x] 3. Contact storage in SQLite (`ContactRepository` port, `SqliteContactRepository`, `findAllWithIds`)
- [x] 4. `SyncContacts` use case
- [x] 5. `MarkContact` use case
- [x] 6. One command per run (`src/cliArgs.ts`: `pickCommand`, `argAfter`)
- [x] 7. CLI flags, `npm run outreach`, docs, and a check on the real database
- [x] 8. `npm test` and `npm run typecheck` pass
