# Specs

This project uses spec-driven development: the spec is written and agreed on **before** the code, and code changes trace back to a spec.

## Layout

```
specs/
  constitution.md        Project principles every spec and plan must respect
  _templates/            Copy these when starting a feature
    spec.md              WHAT and WHY (no implementation details)
    plan.md              HOW (design, layers, files touched)
    tasks.md             Ordered, checkable steps
  NNN-feature-name/      One folder per feature
    spec.md
    plan.md
    tasks.md
```

## Workflow

1. **Spec**: copy `_templates/spec.md` to `specs/NNN-feature-name/spec.md`. Describe behavior, scenarios and acceptance criteria. Resolve every `[NEEDS CLARIFICATION]` marker.
2. **Plan**: write `plan.md`. Check it against `constitution.md`. Say which layers and files change.
3. **Tasks**: break the plan into small tasks in `tasks.md`. Put the test before the code where practical.
4. **Implement**: work through the tasks and tick them off. If the code has to diverge from the spec, update the spec first.
5. **Verify**: `pnpm test` and `pnpm typecheck` pass, and each acceptance criterion is met.

## Index

| #   | Feature                                           | Status      |
| --- | ------------------------------------------------- | ----------- |
| 001 | [Open LinkedIn search](001-open-linkedin-search/spec.md) | Implemented |
| 002 | [Store captured posts](002-store-captured-posts/spec.md) | Implemented |
| 003 | [Capture posts from the search page](003-capture-posts/spec.md) | Implemented |
| 004 | [Console logging and headless mode](004-observability-headless/spec.md) | Implemented |
| 005 | [Near-duplicate posts](005-near-duplicates/spec.md) | Implemented |
| 006 | [Classify job offers](006-classify-job-offers/spec.md) | Implemented |
| 007 | [Store only job offers](007-store-only-job-offers/spec.md) | Implemented |
| 008 | [Email outreach: contacts](008-email-outreach/spec.md) ([design](008-email-outreach/design.md)) | Implemented |
| 009 | [Email outreach: AI-written drafts](009-ai-drafts/spec.md) | Implemented |
| 010 | [Email outreach: sending](010-sending/spec.md) | Implemented |
| 011 | [Resume-grounded drafts](011-resume-grounded-drafts/spec.md) | Implemented |
| 012 | [Find a contact by e-mail address](012-contact-by-email/spec.md) | Implemented |
| 013 | [List a contact's posts as a table](013-contact-posts-table/spec.md) | Implemented |
| 014 | [Show one post in detail](014-post-detail/spec.md) | Implemented |
| 015 | [Do not e-mail the same recruiter or company twice](015-no-repeat-outreach/spec.md) | Implemented |
| 016 | [Show the post description in review](016-review-post-description/spec.md) | Implemented |
| 017 | [Remote-only offers and e-mails tailored to each post](017-remote-only-tailored-drafts/spec.md) | Implemented |
| 018 | [List the sent and failed e-mails](018-sent-emails/spec.md) | Implemented |
| 019 | [Apply to one post from its link](019-direct-link/spec.md) | Implemented |
