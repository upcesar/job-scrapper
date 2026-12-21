# Contributing

Thanks for your interest in job-scrapper. This guide explains how to set up the project and get a change accepted.

The project uses **spec-driven development**: behavior is described and agreed on before the code is written, and every code change traces back to a spec.

## Before you start

- Read the [README](README.md) for what the tool does and how to run it.
- Read the [constitution](specs/constitution.md). Every spec, plan and change must follow it.
- For a new feature or a change in behavior, open an issue first so the idea can be agreed on before you spend time on it.

## Setup

You need pnpm (the version is pinned in `package.json`) and a recent Node.js that includes `node:sqlite` (tested with Node 26).

```bash
git clone https://github.com/upcesar/job-scrapper.git
cd job-scrapper
pnpm install                           # also generates the Prisma client
pnpm exec playwright install chromium  # one-time browser download
pnpm test
pnpm typecheck
```

The tests and the type check need no `.env`. To try the drafting or sending commands, copy `.env.example` to `.env` and fill it in; see "Settings (.env)" in the README.

## Workflow

1. **Branch** from `main`, named after the spec, e.g. `spec-019-short-name`.
2. **Spec.** Copy [specs/_templates/spec.md](specs/_templates/spec.md) to `specs/NNN-feature-name/spec.md`, using the next free number. Describe what and why, not how. Resolve every `[NEEDS CLARIFICATION]` marker.
3. **Plan.** Write `plan.md` from [the template](specs/_templates/plan.md). Check it against the constitution and list the layers and files that change.
4. **Tasks.** Break the plan into small steps in `tasks.md` ([template](specs/_templates/tasks.md)), with the test before the code where practical.
5. **Implement** the tasks and tick them off. If the code has to differ from the spec, update the spec first.
6. **Document.** Update the README if commands, settings or behavior changed, and add your spec to the index in [specs/README.md](specs/README.md).
7. **Verify** that `pnpm test` and `pnpm typecheck` pass and every acceptance criterion is met.

A small fix that doesn't change specified behavior (a typo, an obvious bug) needs no new spec. A bug fix should still come with a test that fails without it.

## Code guidelines

**Architecture.** Dependencies point inward:

| Layer | Holds | May depend on |
| --- | --- | --- |
| `src/domain` | Pure rules and validated types | nothing |
| `src/application` | Use cases and ports (interfaces) | `domain` |
| `src/infrastructure` | Browser, database, e-mail, AI, files, terminal | `application`, `domain` |
| `src/main.ts` | Wiring; the only composition root | everything |

- Folders inside `infrastructure` don't import from each other.
- A new job board or data source is a new implementation of a port, not a change to a use case.
- Domain types reject invalid input when they are created.
- Write strict TypeScript with ES modules.

**Tests.** Pure logic is unit tested with `node:test`, in `*.test.ts` files under `src/`. Keep browser-driven code thin.

**Database.** Schema changes need a new folder in `prisma/migrations/` with a `migration.sql`, alongside the change to `prisma/schema.prisma`. The app applies migrations itself when it opens the database, so never edit one that has already been committed. The Prisma CLI uses `data/posts.db` unless `DATABASE_URL` says otherwise, so point it at a throwaway database while you work.

## Privacy and safety

These rules are not negotiable:

- **Never commit** `.env`, `data/`, `artifacts/`, `logs/`, `.browser-profile/` or any scraped content. They hold credentials and other people's personal data.
- Use made-up names, addresses and posts in tests, specs, issues and pull requests.
- Never log secrets or put them in error messages.
- The tool never types credentials into a site; the user signs in by hand.
- Don't add ways to evade a site's rate limits or access controls, or to send e-mail faster than a person would.
- When testing, set `DB_PATH` to a copy of your database, and send test e-mails only to yourself (`pnpm start --test-email <address>`).

## Commits and pull requests

- Write the commit subject as an imperative sentence, ending with the spec number when there is one: `Add --sent to list sent and failed e-mails (spec 018)`.
- Keep each commit to one logical step.
- In the pull request, link the spec, say what changed and how you checked it, and confirm that the tests and type check pass.

## License

By contributing, you agree that your contributions are licensed under the project's [MIT License](LICENSE).
