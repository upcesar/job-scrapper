# 006 – Classify job offers

- **Status:** Implemented
- **Created:** 2026-11-17

## Summary
Every post is classified as a job offer or not by a keyword rule in the domain layer. The result and the signals found are stored with the post, so the app and plain SQL can both filter on it.

## Motivation
About 30% of captured posts are not job offers: legal articles about contracts, vendor and freelancer pitches, career advice. A SQL keyword query, tuned on 130 labelled posts, found all 91 offers with no false positives. As SQL it had problems: no tests, no word boundaries, no way to read styled Unicode text (𝐇𝐢𝐫𝐢𝐧𝐠), and nothing else in the app could reuse it. This spec moves the same rule into the domain.

## The rule
A post's text is NFKC-normalized and lowercased, then checked for signals in six categories:

| Category | Examples |
| -------- | -------- |
| `hiring` | hiring, job title, role:, position:, opening, interested candidates, resume |
| `contract` | c2c, w2, 1099, b2b, freelance, contractor, IR35, 12-month contract, contract-to-hire, #contract |
| `work_mode` | remote, hybrid, onsite, work mode, location:, offshore |
| `skills` | required skills, key skills, must have, mandatory, requirements, 5+ years, experience: |
| `email` | an e-mail address |
| `salary` | salary, compensation, rate:, /hr, $80, £300, lpa, day rate |

A post is a job offer when **all** of these hold:
1. It has a `hiring` or `contract` signal.
2. It has at least two signals in total, not counting `salary`.
3. It has none of the exclusion phrases: partnership, hiring manager, "i offer", bench resources. These come from pitches and advice that reuse job vocabulary. A phrase is only added after checking that no real job post contains it.

`salary` is reported but never decides, since most offers don't state pay.

## User scenarios
- **Given** a captured post, **when** it is saved, **then** its job-offer flag and signals are stored with it.
- ~~**Given** `npm start -- --saved-data --jobs`, **then** only job offers are listed.~~ Superseded by [007](../007-store-only-job-offers/spec.md): only job offers are stored, so `--jobs` was removed.
- **Given** the rule changes, **when** the user runs `npm start -- --reclassify`, **then** every stored post is classified again and the totals are logged.
- **Given** a database from before this feature, **when** the app opens it, **then** the new columns are added and the stored posts are classified once.
- **Given** a SQL client, **then** `SELECT * FROM posts WHERE is_job_offer = 1` lists the job offers.
- **Given** a local labels file, **when** the user runs `npm run check:classifier`, **then** the false positives and missed offers against those labels are printed.

## Requirements
- **FR-1:** The rule is pure domain code with no I/O. The dictionary is data, kept separate from the decision logic.
- **FR-2:** Patterns use word boundaries where a substring would match the wrong word. For example, `#contract` must not match `#ContractManagement`.
- **FR-3:** The `posts` table gets `is_job_offer` (0/1) and `job_signals` (comma-separated categories).
- **FR-4:** The capture summary logs how many saved posts are job offers. Since [007](../007-store-only-job-offers/spec.md), every saved post is one and the summary logs `notJobOffers` instead.
- **FR-5:** Labels and scraped posts stay in the git-ignored `data/` folder (constitution rule 6). Unit tests use short invented examples.

## Acceptance criteria
- [x] Each category, the exclusion list and styled Unicode are unit tested
- [x] Save stores the flag and signals. Opening an old database migrates and classifies it (unit tested)
- [x] `--reclassify` and `--saved-data --jobs` work on the real database
- [x] `check:classifier` against the 130 labelled posts matches the SQL query: 91 of 91 offers found, 0 false positives

## Amendment 2026-11-25: candidates advertising themselves
Posts 104 and 109 ("NOT A HIRING POST", "NOT FOR BENCH SALES RECRUITERS", "My next opportunity") were accepted as offers. A job seeker lists skills, "contract", "remote" and an e-mail address, which is exactly the evidence the rule looks for, and the app e-mailed them as if they were recruiters. Ten stored posts were of this kind (ids 5, 7, 95, 104, 107, 109, 145, 163, 164, 179), and six of their authors had already been e-mailed.

- **New exclusion phrases**, all first person or at the very start of the post: "not a hiring post", "not for bench sales", "I'm / I am open to new / work / opportunities / remote / freelance / contract work", "I'm / I am #opentowork", "I'm looking for my / a new / next ...", "I'm seeking / exploring my / new", "I'm available for / to start", "my next role / opportunity / position / move", "I can start", "what (do) I bring", "recruiter network", and a post that begins with "Open to work / remote / new / opportunities / contract / freelance".
- **Not used on purpose:** the bare hashtag `#opentowork` and `#benchsales`. Recruiters paste them into real job posts (posts 12, 79, 135 and 175), so they are not evidence.
- **Checked against the stored posts:** of 195 posts, exactly the ten above flip to "not a job offer", and none of the recruiter posts with look-alike wording (for example "Open to remote candidates with any background") changes.
- **Verification query:** `sql/job-offers.sql` carries the same phrases. GLOB cannot anchor to the start of a post, so the two "Open to ..." phrases match anywhere in the SQL. On the live database both give 185 offers.
- **Tests:** a candidate-post test with nine examples, and a test that recruiter posts with `#opentowork`, "open to remote candidates" and "start ASAP" stay offers.
- **Posts already stored** are not touched by this change. `--reclassify` re-marks them, and `--remove-non-job-offers` deletes them.

## Verification query
The original SQL version of the rule is kept in `sql/job-offers.sql` as an independent reference. Run it with `npm run sql -- sql/job-offers.sql data/labelled-posts.db`. On 2026-11-17 it returned the same 91 posts as `is_job_offer = 1`, on both the labelled snapshot and the live database.

## Out of scope
- Extracting field values (rate amounts, location names, stack). That is the extraction spec.
- An LLM or learned classifier. When one is needed, it goes behind a port and this rule becomes one implementation.
- Filtering out W2-only roles. That needs extracted values, not signals.

## Open questions
- None
