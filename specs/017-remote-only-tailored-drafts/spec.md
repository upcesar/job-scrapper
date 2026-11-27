# 017 – Remote-only offers and e-mails tailored to each post

- **Status:** Implemented
- **Created:** 2026-11-27
- **Builds on:** [../007-store-only-job-offers/spec.md](../007-store-only-job-offers/spec.md) (capture), [../009-ai-drafts/spec.md](../009-ai-drafts/spec.md) (`--prepare`), [../011-resume-grounded-drafts/spec.md](../011-resume-grounded-drafts/spec.md) (the prompt) and [../015-no-repeat-outreach/spec.md](../015-no-repeat-outreach/spec.md) (repeat checks).

## Summary
Only job offers that can be done fully remotely are captured and e-mailed. A keyword rule decides at capture, and the AI checks again while it drafts. What the AI finds goes into a `constraints` table of blocking phrases, so the keyword rule improves over time. `--prepare` writes a draft for each new contact and rewrites the unsent drafts whose post or writing instructions changed, each one from a close reading of its own post, and each says the user works successfully with a client 100% remotely.

## Motivation
- The drafts read almost the same. The instructions contain an example sentence about Ascensus, and the AI copies it: on 2026-11-27, 20 of the 22 unsent drafts opened with "At Ascensus".
- The user works remotely. On-site and hybrid offers waste an e-mail, AI tokens and review time.
- A fixed keyword list misses new wordings. Each miss the AI catches should not have to be caught twice.

## Goals
- No on-site, hybrid-only, partly remote or work-mode-silent post is saved by capture or drafted by `--prepare`.
- A growing list of blocking phrases that the user can see and correct.
- No AI tokens spent on a post the constraints table already rejects, or on a draft whose inputs have not changed.
- Drafts that differ because their posts differ.

## Non-goals
- Deciding whether a remote role is open to someone in Brazil. "Remote – India" and "Remote, US only" count as remote.
- Comparing drafts with each other in code. The user still reads every draft.
- An AI call at capture. Capture keeps working without `.env`.
- Rewriting or cancelling approved e-mails (`pending` or later), and any change to `--review`, `--approve-all` or `--send`.
- Deleting stored posts that don't qualify. `--remove-non-job-offers` and `--reclassify` are unchanged.

## Anti-goals
- A learned phrase that silently blocks good posts: every phrase is visible, traceable to its post and can be turned off.
- A claim about remote work, or anything else, that the resume does not support.

## Approaches
| Decision | Options | Chosen |
| -------- | ------- | ------ |
| Which posts qualify | Only posts that offer remote / drop only explicit on-site and hybrid / also drop silent posts that name a place | **Only posts that offer remote.** Chosen by the user. Most silent posts name a city or ask for local candidates. |
| How remote work is detected | Keyword rule only / AI judges every captured post / keyword rule plus an AI check while drafting | **Rule plus AI check**, with the AI adding phrases to a table. Chosen by the user. No extra requests, and capture needs no API key. |
| How drafts are made to differ | New instructions only / also list the post's needs and matching resume facts first / also compare drafts in code | **List needs and facts first.** Chosen by the user. |

## User scenarios
- **Given** a post that says "100% Onsite", "Hybrid – 3 days onsite" or nothing about remote work, **when** capture runs, **then** it is not saved and the log says why.
- **Given** a post that says "Location: remote / hybrid", **when** capture runs, **then** it is saved, because remote is an option.
- **Given** a post that says "90% Remote – occasional onsite meetings", **when** capture runs, **then** it is not saved.
- **Given** an on-site post that only says "collaborate with remote teams", **when** `--prepare` runs, **then** the AI reports it is not remote, no draft is written, and the words that show it are added to the constraints table. A later post with those words is rejected by capture.
- **Given** a stored post that contains an active phrase, **when** `--prepare` runs, **then** it is skipped, or its draft cancelled, without an AI call.
- **Given** an unsent draft whose post qualifies and whose post or writing instructions changed since it was written, **when** `--prepare` runs, **then** its subject and body are replaced with newly written ones.
- **Given** an unsent draft whose inputs are unchanged, **when** `--prepare` runs, **then** it is kept as it is, without an AI call.
- **Given** an unsent draft whose contact has no qualifying post, **when** `--prepare` runs, **then** the draft is cancelled and the contact goes back to `new`.
- **Given** the AI added a wrong phrase, **when** the user turns it off, **then** it stops blocking, and the post it came from is judged again on the next `--prepare`.

## Requirements

### Remote rule
- **FR-1:** A pure domain function takes a post's text and the active phrases and returns either "remote" or the reason it is not: `no remote mention` or `blocked by "<phrase>"`.
- **FR-2:** The text is NFKC-normalized and lowercased, with dash variants and runs of spaces collapsed. Hashtags and mentions of a remote interview are ignored.
- **FR-3:** A post is remote when it still contains one of: remote, remotely, remoto/a(s), remotamente, work from home, WFH, home office, teletrabalho, teletrabajo; **and** it contains no active phrase, matched as whole words.
- **FR-4:** "Hybrid" and "on-site" alone are never blocking phrases in the seed list, so "remote or hybrid" qualifies and "hybrid search" has no effect.

### Constraints table
- **FR-5:** A new `constraints` table holds: id, phrase, source (`seed`, `ai`, `user`), active, source post id (AI rows), note, created date.
- **FR-6:** The migration seeds these active phrases: "not a remote position", "not a fully remote", "no remote option", "occasional onsite", "occasional on-site", "occasional office", "initially remote", "90% remote", "80% remote", "70% remote", "60% remote", "50% remote", "day remote", "days remote", "rest remote".
- **FR-7:** Commands:
  - `pnpm start --constraints` lists id, on or off, source, phrase, source post id, note and date.
  - `pnpm start --constraint-add "<phrase>"` adds an active `user` phrase. An empty or existing phrase is an error.
  - `pnpm start --constraint-set <id> on|off` turns one on or off. `off`, also on a row that is already off, clears the AI's "not remote" verdict on the row's source post and on every post containing its phrase. A row with no phrase cannot be turned on.
- **FR-8:** Commands that need no `.env` today still need none.

### Capture
- **FR-9:** A post is saved only when it is a job offer (spec 006) and remote (FR-3). A rejected one logs `Post discarded: not remote` with the reason. The capture summary adds `notRemote`.

### AI check while drafting
- **FR-10 (table first, to save tokens):** Before any AI call, for new contacts and unsent drafts alike, `--prepare` checks the post: it is a job offer, it passes FR-3 against the active phrases in the constraints table, and it has no earlier "not remote" verdict from the AI. A post that fails any of these is never sent to the AI. The log gives the reason, and the summary counts these posts as `blockedByRule`. The check reads the table as it is at that moment, so a phrase added earlier in the same run already applies.
- **FR-10a:** On a "not remote" verdict the AI is told to leave the needs, facts, subject and body empty, so a rejected post costs few output tokens.
- **FR-11:** The drafting reply holds, in this order: whether the post offers the role fully remotely; if not, words copied from the post that state the on-site, hybrid or presence requirement (never just a place or a job title); the post's two or three key needs; the resume facts that answer them; the subject; the body. A "remote or hybrid" role counts as fully remote. On-site, hybrid-only, partly remote, local-presence roles, and "remote" used about something else do not.
- **FR-12:** The verdict is stored on the post (remote, not remote, or not yet judged).
- **FR-13:** On a "not remote" verdict no draft is written from that post, and the contact's next qualifying post is tried. The verdict adds an `ai` row, with an empty phrase if the AI gave none, unless FR-15 applies.
- **FR-14:** The AI's phrase is added **active** when all of these hold, and **off**, with the reason in the note, when one fails:
  - it appears word for word in that post, outside hashtags;
  - it has 2 to 8 words and at most 60 characters;
  - it holds no e-mail address;
  - it appears in no post the AI has judged remote;
  - it is not part of "100% remote", "fully remote", "work from home", "work from anywhere", "location: remote" or "remote or hybrid";
  - it does not start with "location" or "work location" (added after the code review);
  - if it names remote or hybrid work, it also rules it out, with a negation, "occasional", "initially" or a percentage under 100 (added after the code review).
- **FR-15:** A phrase already in the table is not added again, and a phrase the user turned off is never turned back on by the AI. A newly active phrase applies to the posts checked later in the same run.
- **FR-16:** A style rewrite (spec 009) uses only the subject and body of the second reply. The first verdict stands. If the second subject or body is empty, the first e-mail is kept, with its warnings.

### Drafting and re-drafting
- **FR-17:** `--prepare` first handles unsent drafts (contact `drafted`, outbox row `draft`), then `new` contacts.
- **FR-17a (rewrite limit):** Each draft stores a fingerprint of what it was written from: the instructions, the message about the post (post text, author, profile, language and location line), the resume and the signature. When the fingerprint for the contact's first qualifying post equals the stored one, the draft is kept, no AI call is made and the summary counts it as `unchanged`. A draft with no fingerprint, like every draft written before this change, counts as changed. Changing the AI model alone does not cause a rewrite.
- **FR-18:** An unsent draft with a qualifying post and a changed fingerprint is rewritten in place: same row and status, new subject, body, language and warnings. The old text is replaced only once the new text exists.
- **FR-19:** An unsent draft with no qualifying post is cancelled and its contact moved `drafted` → `new`, in one transaction, with an event naming the reason. The `--mark` rules are unchanged.
- **FR-20:** Rewrites skip the repeat checks of spec 015. `new` contacts keep them, and a draft cancelled in this run no longer counts against its company.
- **FR-21:** An AI error still stops the run. Drafts not yet rewritten keep their old text, and the next run does them.
- **FR-22:** The `Drafts prepared` summary adds `rewritten`, `cancelled`, `unchanged` (no AI call), `blockedByRule` (no AI call), `notRemote` (AI verdicts) and `phrasesAdded`.

### What the e-mail says
- **FR-23:** The example sentence about Ascensus is removed, and no other sample sentence replaces it.
- **FR-24:** The e-mail opens with the resume work that best answers the post's most important need. It may come from any employer in the resume, not the most recent by default. The opening, the link to the post and the closing question are worded for that post.
- **FR-25:** Each body has one sentence, in the post's language and in varied wording, saying the sender has been working 100% remotely and successfully with a client, based on the remote contract in the resume. It states no duration the resume does not support.
- **FR-26:** The style check adds a problem when no sentence of the body has both a remote-work word and a success word in the post's language.
- **FR-26a (added after the first real run):** The instructions also say: claim the post asks for something only when its text says so, never infer it from the job title, and claim less for a thin post; name a technology at an employer only where the resume lists it there; cover each main required skill of the post that the resume shows anywhere; describe the work in terms of the post's needs instead of copying the resume's sentences.
- **FR-27:** All other rules of specs 009 and 011 still hold, including 60 to 150 words.
- **FR-28:** The README describes the remote rule, the constraints commands and re-drafting.

## Acceptance criteria
- [x] Unit tests cover the scenarios' wordings, hashtag-only remote, remote interview only, "hybrid search" in a remote post, and each seed phrase.
- [x] Capture saves only remote job offers and reports `notRemote`, with no `.env` present. (Checked by unit test and code path; no live LinkedIn capture was run.)
- [x] With a writer that fails if called: a post blocked by a phrase, by a stored verdict or by having no remote mention causes no call, both for a new contact and for an unsent draft.
- [x] A phrase learned from one post stops a later post in the same run without a call.
- [x] Each condition in FR-14 has a test that leaves the phrase off.
- [x] With a fake writer: a "not remote" verdict writes no draft, stores the verdict, adds the row, and a second run makes no call for that post.
- [x] With a writer that fails if called: a second run over unchanged drafts makes no call.
- [x] A changed post, instruction, profile, resume or signature, or a missing fingerprint, causes one rewrite.
- [x] With a fake writer: a draft is rewritten in place; one with no qualifying post is cancelled and its contact is `new`; an error midway leaves the remaining drafts unchanged.
- [x] Turning off an `ai` row lets its post be judged again.
- [x] The system prompt has no sample sentence and asks for the needs, the facts and the remote-work sentence.
- [x] A database from before this change opens with the seed phrases and all posts not yet judged.
- [x] Real run, on a copy of the database and after the user approves the spend: every draft mentions remote work, no two drafts open with the same sentence, and each names a detail of its own post.
- [x] `pnpm test` and `pnpm typecheck` pass.

## Effect on current data
Measured on 2026-11-27 with a rough version of the rule; real counts may differ.
- 251 of 378 stored offers qualify.
- Of 22 unsent drafts, 3 are rewritten (contacts 184, 188, 197) and 19 are cancelled.
- 3 `new` contacts (146, 158, 173) get drafts.
- 167 sent e-mails are untouched.

## Left to the builder
- Layer layout, port and table names, and the wording of the instructions and log lines, within the constitution.
- The AI effort level, if `low` reads posts too shallowly.
- The remote-work word list per language.

## Open questions
- None
