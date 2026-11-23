# 011 – Resume-grounded drafts

- **Status:** Implemented
- **Created:** 2026-11-23
- **Builds on:** [../009-ai-drafts/spec.md](../009-ai-drafts/spec.md). Changes how phase 009's prompt gets its facts and how the e-mail is worded. Review, outbox and sending are unchanged.

## Summary
The AI that writes each first e-mail now reads the user's resume PDF and takes every fact about the user from it. The e-mail leads with one concrete piece of work and why it matters for the post, not with a count of years. It greets a person by first name, and otherwise greets the company's team.

## Motivation
- Phase 009 took its facts from `data/profile.md`, a short summary the user writes. When that file was lost and rebuilt from the sample, the AI wrote e-mails about a fictional person (eleven years, European banks, a logistics migration). Ten of them were sent before anyone noticed. A hand-kept summary can drift from the real record, and the resume cannot.
- "Eleven years of back-end work" says little. A specific system, its scale and its regulated setting show the recruiter that the user has solved the problem the post describes.
- Many posts come from a company with no person's name. A greeting with no name reads as a form letter, and "{company} team" reads as written for them.

## User scenarios
- **Given** a new contact and a resume at `RESUME_PATH`, **when** the user runs `pnpm start --prepare`, **then** each draft uses only facts the resume states, and the resume PDF is sent to the AI provider with the post.
- **Given** the profile summary and the resume disagree, **when** a draft is written, **then** the resume wins.
- **Given** the author is a person (for example "Anton Petrov"), **when** the draft is written, **then** it starts "Hi Anton,".
- **Given** the author is a company or unknown, **when** the draft is written, **then** it starts "Hi Acme team," with the company name taken from the author field or the post, and "Hi team," only when no company name appears anywhere.
- **Given** a post for a regulated-finance back-end role, **when** the draft is written, **then** it opens with one resume project in that area (employer, what the system does, scale, regulatory constraint), then one sentence on why it is directly relevant, and it does not open with a number of years.
- **Given** a post that names a stack, a product and a main problem, **when** the draft is written, **then** it uses those terms, ties the opening project to them and mentions at least one specific detail from the post; a requirement the resume does not show is not claimed.
- **Given** `RESUME_PATH` is missing from `.env` or the file is not a PDF under 5 MB, **when** the user runs `--prepare`, **then** the run stops before any API call, with a one-line message.

## Requirements
- **FR-1:** `--prepare` reads the PDF at `RESUME_PATH` (the same setting and checks `--send` uses) and passes it to the AI as an attached document with every draft request. A missing setting or bad file stops the run before any API call.
- **FR-2:** The fixed instructions name the attached resume as the only source of facts about the sender and forbid inventing or rounding up anything it does not say. The profile in the user message is described as the user's own summary of it, and the resume wins on any disagreement.
- **FR-3:** The prompt asks for problems solved, not years of experience: no "X years of experience", no opening with a year count. It asks for one concrete resume project to open with (employer, purpose, scale, constraints) and one sentence on why it is relevant to the post, and gives one example of that structure with a warning not to reuse its facts when the post does not call for them.
- **FR-3a:** The prompt asks the AI to read the post (the job description) first and find its two or three key needs (stack, domain, main problem or responsibility, any named product or constraint). The e-mail uses the post's own terms for them, picks the resume facts that answer them, and mentions one specific detail from the post, so it could not be sent unchanged to a different post. A need the resume does not show is left out, never claimed.
- **FR-4:** Greeting: first name when the author is a person; otherwise "{company} team" with the company from the author field or the post; "Hi team," as the last resort.
- **FR-5:** The resume is marked cacheable in the provider request, so the drafts in one run reuse it.
- **FR-6:** The prompt contract stays provider-neutral. `EmailPrompt` carries the PDF as base64 text, and only the Anthropic adapter turns it into a document block.
- **FR-7:** All phase 009 rules still hold: 60 to 150 words, plain text and punctuation, no rate, visa or permit, location only when the post values time zones, no signature in the body, and no recruiter e-mail address sent to the provider.

## Acceptance criteria
- [ ] The system prompt names the resume as the only source of facts, says the resume wins over the profile, and forbids year-count openings.
- [ ] The prompt tells the AI to find the post's key needs, use its terms, mention one specific detail and omit needs the resume does not show.
- [ ] The prompt holds the greeting rule for a person, a company and no name.
- [ ] A prompt built with a resume carries it, `withRetryProblems` keeps it, and one built without it has none.
- [ ] The Anthropic request puts the resume first as a base64 PDF document marked `cache_control: ephemeral`, then the user text; with no resume the content is the plain user text.
- [ ] `--prepare` without `RESUME_PATH` fails with a one-line message and makes no API call.
- [ ] Real run: after `--prepare`, no draft contains facts that are absent from the resume (checked by reading the drafts in `--review`), and each draft names a specific detail of its own post.
- [ ] `pnpm test` and `pnpm typecheck` pass.

## Out of scope
- Extracting the resume to text. The PDF goes to the provider as is.
- Choosing a different resume per post, or per language.
- Checking drafts against the resume in code. The user still reads every draft in `--review`.
- Changing what `data/profile.md` holds: it still supplies the summary, the location and the signature.
- Other providers. A provider whose API cannot take a PDF needs its own adapter step.

## Privacy note
The resume PDF now also goes to the AI provider, together with the post text, the author's name and the profile. It contains the user's phone number and e-mail address as well as the work history. The user chose this. [../constitution.md](../constitution.md) rule 6 records the change. The recruiter's address still never leaves the machine.

## Open questions
- Should the phone number be removed from the copy of the resume sent to the AI? The AI does not need it.
