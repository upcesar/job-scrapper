# 010 – Tasks

Plan: [plan.md](plan.md). The plan holds the tests and interfaces for each task.

- [ ] 1. `.env` text checks: UTF-16, broken lines, unclosed quotes, duplicate keys, unknown keys
- [ ] 2. The bootstrap guard: `loadEnv` checks, then applies; `main.ts` logs one line and exits 1, with no stack trace
- [ ] 3. Send settings (`readSendConfig`) and the resume check
- [ ] 4. Sending rules: backoff, caps, delay, Message-ID, SMTP error classes
- [ ] 5. Outbox send transitions in SQLite, `busy_timeout`, `--mark` side effects
- [ ] 6. `MailSender` port and the nodemailer SMTP adapter
- [ ] 7. `SendOutbox` use case
- [ ] 8. `SendTestEmail` and the new CLI flags
- [ ] 9. Wiring, README, constitution rule 7, free checks (real sends only with your approval)
- [ ] 10. `npm test` and `npm run typecheck` pass
