# 009 – AI-written drafts and review

- **Status:** Implemented
- **Created:** 2026-11-18
- **Design:** phase 2 of [../008-email-outreach/design.md](../008-email-outreach/design.md). This spec replaces that design's template-based drafting.

## Intent
For every new contact, an AI model writes the first e-mail (subject and body) from what the recruiter's post asks for. It writes in the post's language, about the user's real skills and experience, and in a plain style that doesn't read as machine-written. The user reads every draft in the terminal and approves, edits, skips or blocks it. Approved e-mails go into the outbox. Phase 010 sends them, and nothing in this phase sends mail.

## Goals
- One draft per `new` contact. The subject and body are specific to the post, and the "about you" part picks the skills and problems that match it.
- Plain text: basic punctuation, no emojis, no stock phrases, short.
- The e-mail is written in the post's language: English, Portuguese or Spanish. The language is detected when the post is saved and stored in `posts.lang`.
- Rate and visa are never mentioned. City and country appear only when the post makes time zone an advantage.
- The AI provider can be swapped. Anthropic (Claude Haiku 5.5) is the first adapter, and the provider is chosen in `.env`.
- Settings live in a git-ignored `.env`. A committed `.env.example` and a README section explain how to create it.
- The review gate from the design is unchanged: approve, edit, skip, never or quit.

## Non-goals
- Sending, SMTP, the resume attachment (phase 010). This phase only adds the SMTP keys to `.env.example`.
- Follow-up text (phase 011).
- Adapters for other providers. The interface is ready for them, and only Anthropic is built.
- Lists of stock phrases in Portuguese and Spanish. The checks on numbers, visa words and location cover every language. The stock-phrase list starts in English only.

## Amendment 2026-11-25
`--prepare` drafts a `new` contact only from a post the current job-offer rule still accepts. A contact whose posts are all rejected (for example after the rule learned to exclude candidates' own posts, spec 006) is counted in `withoutPost`, logged as `Contact without a job-offer post, no draft`, and left as `new`, so no e-mail goes out and no data has to be deleted first.

## Anti-goals
- A draft that claims experience the profile doesn't contain.
- A draft that mentions rate, visa or work permit, or the user's location when time zone doesn't matter.
- Capture, contacts or `--mark` failing because `.env` is missing or incomplete.
- An API key or password in git, in logs, or in an error message.
- Sending the recruiter's e-mail address to the AI provider. The model doesn't need it.

## Constraints
- **Existing project rules** apply (layered architecture, `node:test`, strict TypeScript ESM), plus phase 008's contacts and the one-command-per-run CLI.
- **Constitution changes**, made in this phase with the reasons recorded:
  - **Rule 5:** browser sign-in stays manual. API keys and the SMTP password live only in the git-ignored `.env`, and are never logged.
  - **Rule 6:** the text of the post being answered, the author's name and the user's profile are sent to the chosen AI provider when drafting. Nothing else leaves the machine.
- **Cost:** with Claude Haiku 5.5 a draft costs about 0.03 to 0.07 cents. The app logs the real token counts.
- **Current data:** all 91 saved posts are English, and terse keyword-list posts carry little language signal.

## Approaches considered
| Decision | Options | Chosen |
| -------- | ------- | ------ |
| Who writes the e-mail | Fixed templates with placeholders / an AI model per post | **AI model.** Chosen by the user, so each e-mail answers its post. |
| Where the model runs | Cloud / local | **Cloud, Claude Haiku 5.5.** Chosen by the user, because more natural text matters most. |
| Provider coupling | Call the Anthropic SDK from the use case / a provider-neutral port with adapters | **Port and adapters.** Chosen by the user. Prompt, profile, checks and retry stay provider-neutral. |
| Language detection | Common-word count / `franc` library / ask the AI | **Common-word count**, for `en`, `pt`, `es`. Chosen by the user. It is pure, testable, adds no dependency, and keeps capture independent of `.env`. |
| Checking the output | Trust the prompt / a second AI pass to judge / a deterministic check in code | **Deterministic check, one retry.** My call: it is cheap and testable, and it works the same for every provider. |

## How it works

```
capture ──► posts (+ lang)            data/profile.md        .env (LLM_*)
                 │                           │                    │
--prepare: sync contacts ─► for each new contact:                 │
   earliest post ─► buildEmailPrompt(post, lang, profile, tz?) ─► EmailWriter (Anthropic adapter)
                         ▲                                        │ {subject, body}
                         └──── retry once with the problems ◄── checkEmailStyle ✗
                                                                  │ ✓ (or ✗ twice: keep, with warnings)
                              body + signature ─► outbox row (draft) + contact drafted   [1 transaction]
--review:  draft ─► approve / edit / skip / never / quit ─► pending / cancelled + contact status [1 transaction]
```

### Domain (pure, unit tested)
- **`detectLanguage(text): "en" | "pt" | "es"`**
  - Counts hits from a list of about 25 frequent words per language, on NFKC-lowercased words. The lists avoid words shared by Portuguese and Spanish, such as `de`, `que` and `para`.
  - The winner needs at least 3 hits and more than the runner-up. Otherwise the result is `en`.
  - `Post` gets a `language` getter, the same pattern as `jobOffer`.
- **`mentionsTimeZone(text): boolean`:** true when the post contains time-zone signals:
  - zone abbreviations, as whole words: EST, EDT, CST, PST, GMT, BST, CET, UTC;
  - the phrases "time zone", "timezone", "overlap", "US hours", "business hours";
  - "nearshore" and "LATAM";
  - and their Portuguese and Spanish forms ("fuso horário", "zona horaria", "horario").
- **`parseProfile(text): Profile`:** reads `data/profile.md`, a Markdown file with fixed headings:
  - `## Skills`, `## Experience` and `## Problems I solve` (free text);
  - `## Location`, with lines `City:`, `Country:` and `Time zone:`;
  - `## Signature`, appended to every e-mail exactly as written.

  A missing section throws with its name.
- **`buildEmailPrompt(input): EmailPrompt`:** `{ system, user }`, provider-neutral.
  - **System prompt.** It is fixed, so it can be cached, and contains:
    - the style rules;
    - "use only facts from the profile";
    - "never mention rate, pay, visa, sponsorship or work permits";
    - "write in <language>";
    - "60 to 150 words, a subject under 60 characters";
    - "no greeting line with a placeholder";
    - "no signature" (the code adds it).
  - **User message.** Contains the post text, the author's name as LinkedIn shows it, the profile without the signature, and one of two location instructions. My call: the full name rather than a computed first name, because some authors are companies and the model handles the greeting better from the full name.
    - "you may mention <City, Country> because the post values time-zone overlap", or
    - "do not mention where the user lives".
- **`checkEmailStyle(draft, context): string[]`:** an empty list means the draft passes. Each problem is a short sentence that is shown to the model on the retry and to the user in review. It flags:
  - emoji (`\p{Extended_Pictographic}`);
  - em and en dashes, curly quotes, the `…` character, Markdown (`**`, `#`, lines starting with `- `);
  - bracketed placeholders such as `[Name]`;
  - a body outside 60–150 words, or a subject over 60 characters or with an emoji. My call: the check runs before the signature is added, so the signature never counts or trips a rule;
  - money: a currency symbol or code next to a number, `/hr`, "per hour", "por hora";
  - the words rate, visa, sponsorship, work permit, visto or patrocínio;
  - the profile's city or country when the post doesn't mention time zones;
  - English stock phrases, from a list in `domain/emailStyleRules.ts` (data, kept separate from the logic, like `jobOfferRules.ts`).
- **`parseMessage` / `formatMessage`:** the editable text format (`To:`, `Subject:`, a blank line, the body) used when the user edits a draft in review.

### Application
- **Ports:**
  - **`EmailWriter`:** `write(prompt: EmailPrompt, retryProblems?: string[]): Promise<{ subject; body; inputTokens; outputTokens }>`.
  - **`ProfileSource`:** `load(): Promise<string>`.
  - **`DraftReviewer`:** shows a draft and returns the decision.
  - **`ContactRepository`** gains the outbox draft methods: create, find, approve, dismiss.
- **`PrepareDrafts`:**
  1. Load and parse the profile first. A broken profile stops the run before any API call.
  2. For each `new` contact, oldest first, take its earliest post. Build the prompt with that post's `lang` and `mentionsTimeZone`, call the writer, and check the result.
  3. If the check fails, retry once with the problems listed. If it fails again, keep the draft with its problems stored as warnings.
  4. Append the signature, then create the draft and move the contact to `drafted` (one transaction).
  5. Log each draft's tokens, and the totals at the end.
  6. **An API error stops the run.** Contacts already drafted stay drafted, and running `--prepare` again carries on with the rest, because only `new` contacts are picked up.
- **`ReviewDrafts`:** as in the deleted plan. It shows the warnings and the post language with each draft. A failed approval, such as an edited address that belongs to another contact, shows the reason and asks again.

### Infrastructure
- **`infrastructure/config/env.ts`:**
  - Loads `.env` with `process.loadEnvFile()` when the file exists.
  - **`readLlmConfig()`** returns `{ provider, model, apiKey }`, read from `LLM_PROVIDER`, `LLM_MODEL` and `LLM_API_KEY`. A missing value throws `Missing LLM_API_KEY in .env. See "Settings (.env)" in the README.`
  - Only the commands that need a setting read it.
- **`infrastructure/llm/AnthropicEmailWriter.ts`:**
  - Uses the official `@anthropic-ai/sdk`, the one new dependency, through `client.messages.create`.
  - Uses structured output, `output_config.format` as a JSON schema `{ subject: string, body: string }`, and effort `low`.
  - Throws a clear error on `stop_reason: "refusal"` or `"max_tokens"`.
  - Uses the SDK's typed errors. An authentication error says to check `LLM_API_KEY`.
- **`main.ts`** builds the writer from `LLM_PROVIDER`. `anthropic` is the only value accepted today, and any other value throws `Unsupported LLM_PROVIDER "<x>". Supported: anthropic.`
- **`infrastructure/profile/FileProfileSource.ts`:** reads `data/profile.md`. If the file is missing, the error says to copy `profile.example.md` (committed) to `data/profile.md` and fill it in.
- **Persistence:**
  - `posts.lang` is set on insert. A migration fills it in for existing posts, like spec 006.
  - The `outbox` table follows the design schema, with a nullable `message_id` (set in phase 010) and a `warnings` text column.
- **Terminal reviewer:** `node:readline/promises`. Edit opens `$EDITOR` (notepad when unset) on a temp file in the `parseMessage` format.

### Files and settings
- **`.gitignore`** adds `.env`. A check confirms git ignores it.
- **`.env.example`** (committed) holds every key with no secrets: the `LLM_*` keys for this phase, and the SMTP and sending keys for phase 010.
- **`profile.example.md`** (committed) is a filled-in fictional profile showing the format.
- **README, new section "Settings (.env)":**
  - copy `.env.example`, with commands for PowerShell and bash;
  - each key and where to get it (the Anthropic Console for the API key; the Hostinger mailbox for SMTP, whose address must be the From address);
  - a table of which commands need which keys;
  - how to check it;
  - never commit or share it, and how to revoke a leaked key.
- **README, new sections:**
  - "Profile": how to write `data/profile.md`.
  - "Drafts and review".
- **`DB_PATH`** can point at another database, so checks run on a copy.

## CLI
```
npm start -- --prepare    sync contacts, then draft an e-mail for every new contact (needs LLM_* in .env)
npm start -- --review     approve / edit / skip / never / quit each draft
npm run outreach          --prepare, then --review
```

## Changes from the approved design
- **Drafting uses an AI model** with a profile, instead of templates with placeholders. The design's "templates first, AI later" non-goal is reversed by the user.
- **`.env` arrives in this phase** (the design had it in phase 010), because the AI writer needs a key.
- **Language detection and `posts.lang` are new.**
- **Carried over from the deleted template plan:**
  - `message_id` is set in phase 010;
  - follow-up rows are created when the first e-mail is sent (phase 011);
  - `--prepare` syncs contacts first;
  - an edited `To:` changes the contact's address, or fails if another contact owns it.

## Testing
- **Domain unit tests:** language detection (clear and terse posts, ties), the time-zone signals, profile parsing, prompt contents (location instruction both ways, language, no address), every rule in the style check, and the message format round trip.
- **`PrepareDrafts` with a fake writer:**
  - a pass on the first try;
  - a retry that passes;
  - two failures, giving a draft with warnings;
  - an API error that stops the run, after which a rerun continues;
  - a missing profile, which stops the run before any call;
  - the signature appended;
  - a run with nothing to draft.
- **Storage tests:** the outbox transactions (create, approve, dismiss, an address conflict) and the `lang` migration.
- **Config tests:** a missing key and an unsupported provider, with messages that never contain a key's value.
- **Manual checks, on a copy of the database, after the user approves the spend (about 4 cents):**
  - `--prepare` for all 61 contacts, then read a sample of drafts;
  - `--review` with piped keys;
  - the edit flow, by hand in the user's terminal.

## Left to the builder
- The exact word lists for language detection, time zones and stock phrases, as long as each list has tests and the current 91 posts all detect as `en`.
- The wording of the system prompt, within the rules above.
- The layout of the review screen.
