# Constitution

Rules that every spec, plan and change must follow. Change them only on purpose, and record why.

1. **Layered architecture.** `domain` has no dependencies. `application` depends only on `domain`, and defines ports (interfaces). `infrastructure` implements those ports and holds all Playwright and site-specific code. `main.ts` is the only composition root. Inside `infrastructure`, each external concern has its own folder (`linkedin/`, `persistence/`, `browser/`) and folders do not import from each other.
2. **Ports first.** A new job board or data source is a new `infrastructure` implementation of an `application` port. It does not change use cases.
3. **Test the logic.** Pure logic (URL building, validation, parsing) is unit tested with `node:test`. Browser-driven code is kept thin so it needs little testing.
4. **Validate at the boundary.** Domain types reject invalid input when they are created (e.g. `SearchQuery.create`).
5. **Human in the loop for auth.** The tool never types credentials into a site: the user signs in manually and the session lives in `.browser-profile/`. API keys and the SMTP password live only in the git-ignored `.env`, and are never logged or put in an error message. *Changed in spec 009: drafting and sending need an API key and a mailbox password, and a git-ignored file is the narrowest place to keep them.*
6. **Private data stays local.** `.browser-profile/`, `.env`, `data/` and any scraped results are git-ignored. When drafting, the text of the post being answered, its author's name, the user's profile and the user's resume PDF are sent to the chosen AI provider; nothing else leaves the machine, and never the recruiter's e-mail address. *Changed in spec 009: an AI-written e-mail needs the post and the profile, and nothing more. Changed in spec 011: the e-mail takes its facts from the resume, so the resume PDF goes too.*
7. **Respect the target sites.** Keep request volume low and human-paced. No evasion of rate limits or access controls. E-mail is sent at a human pace: one at a time, 30–90 s apart, under daily and hourly caps set in .env. *Added in spec 010: a burst from a new mailbox gets it flagged.*
8. **Strict TypeScript, ESM.** `pnpm typecheck` and `pnpm test` must pass before a task is done.
