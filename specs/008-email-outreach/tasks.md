# 008 – Tasks

Plan: [plan.md](plan.md). The plan holds the tests and interfaces for each task.

- [ ] 1. Extract e-mail addresses from a post (`src/domain/extractEmails.ts`)
- [ ] 2. Contact entity and status transitions (`src/domain/Contact.ts`)
- [ ] 3. Contact storage in SQLite (`ContactRepository` port, `SqliteContactRepository`, `findAllWithIds`)
- [ ] 4. `SyncContacts` use case
- [ ] 5. `MarkContact` use case
- [ ] 6. One command per run (`src/cliArgs.ts`: `pickCommand`, `argAfter`)
- [ ] 7. CLI flags, `npm run outreach`, docs, and a check on the real database
- [ ] 8. `npm test` and `npm run typecheck` pass
