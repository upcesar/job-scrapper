# 007 – Store only job offers

- **Status:** Implemented
- **Created:** 2026-11-17

## Summary
Capture keeps only the posts that the job-offer rule from spec 006 accepts. Other posts are discarded before saving and logged. A cleanup command removes non-offers that are already stored.

## Motivation
About 30% of captured posts are not job offers: legal articles about contracts, vendor pitches, career advice. Spec 006 flags them, but they still fill the database and every listing. The user only wants job offers stored.

## Trade-off
A false positive (a non-offer the rule accepts) is still stored, so the user can spot it and fix the rule. A missed offer (a real offer the rule rejects) is never stored, so it can't be seen in the database. Two mitigations:
- Every discarded post is logged with its author, signals and opening text.
- A snapshot of the labelled posts is kept in `data/`, so `check:classifier` can still measure missed offers.

## User scenarios
- **Given** a capture run, **when** a post is not a job offer, **then** it is not saved, it is logged at debug level, and the run summary counts it as `notJobOffers`.
- **Given** non-offers stored before this feature, **when** the user runs `npm start -- --remove-non-job-offers`, **then** they are deleted (including from keyword search) and each removal is logged.
- **Given** the rule changes, **when** the user runs `--remove-non-job-offers`, **then** the current rule decides. The stored flag is not used, so no `--reclassify` is needed first.
- **Given** `npm run check:classifier -- data/labelled-posts.db`, **then** the rule is checked against the labelled snapshot, including the discarded posts.

## Requirements
- **FR-1:** The decision belongs to the `CapturePosts` use case, which uses `post.jobOffer` (spec 006). The repository still stores whatever it is given.
- **FR-2:** The run summary reports `found`, `notJobOffers`, `saved` and `duplicates`. `savedJobOffers` is dropped, because every saved post is now an offer.
- **FR-3:** `--saved-data --jobs` is removed, because every stored post is now an offer. The listing shows each post's signals.
- **FR-4:** `check:classifier` takes an optional database path. The default is `data/posts.db`.
- **FR-5:** The `is_job_offer` and `job_signals` columns stay. `job_signals` still explains each post, and SQL that filters on `is_job_offer = 1` keeps working.

## Acceptance criteria
- [x] Non-offers are not saved and are counted (unit tested)
- [x] Stored non-offers are removed from posts and from keyword search (unit tested)
- [x] The real database keeps only the 91 offers. A backup and the labelled snapshot are kept
- [x] `check:classifier` on the snapshot still reports 91/91 and 0 false positives

## Out of scope
- Keeping discarded posts in a separate table for review. Revisit if missed offers turn out to matter.

## Open questions
- None
