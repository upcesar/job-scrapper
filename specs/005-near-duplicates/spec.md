# 005 – Near-duplicate posts

- **Status:** Implemented
- **Created:** 2026-11-17

## Summary
Treat reworded copies and reshares of a post as duplicates, so the database keeps one record per post. A `--remove-duplicates` command cleans copies that are already stored.

## Motivation
Spec 002's text check (FR-4) needs the first 200 characters to match exactly. On 97 real posts it missed two copies: a repost with one word changed ("Long term Contract" → "Contract") and a reshare with the recruiter's email added at the top. This answers spec 002's open question about the 200-character window.

## Measurement (97 posts, 2026-11-17)
Overlap = share of the shorter post's 3-word phrases that also appear in the longer one.

| Pair | Overlap | Verdict |
| ---- | ------- | ------- |
| Same job, one word changed | 0.96 | duplicate |
| Reshare with an email added | 0.91 | duplicate |
| Same author, same article, different hook | 0.73 | separate posts |
| Different jobs sharing a skills list | 0.63 | separate posts |
| One job rewritten by three recruiters | 0.28–0.39 | same job, but text can't tell it apart from the row above |

A threshold of 0.8 separates the duplicates from the rest.

## User scenarios
- **Given** a stored post, **when** a copy that overlaps by 0.8 or more is captured, **then** it is not saved and counts as a duplicate.
- **Given** copies already stored, **when** the user runs `npm start -- --remove-duplicates`, **then** the earliest saved post of each group is kept, the later copies are deleted (including from keyword search), and each removal is logged.
- **Given** no copies, **when** `--remove-duplicates` runs, **then** nothing is deleted.

## Requirements
- **FR-1:** Text is NFKC-normalized (so 𝐇𝐢𝐫𝐢𝐧𝐠 matches Hiring), lowercased and split into words. Punctuation is ignored.
- **FR-2:** Two posts are near-duplicates when the overlap of their 3-word phrases is at least 0.8.
- **FR-3:** Posts with fewer than 20 phrases are never near-duplicates, because short texts overlap by chance. Exact copies are still caught by spec 002.
- **FR-4:** The checks from spec 002 (same id, same opening text) stay in place.

## Acceptance criteria
- [x] The measured cases above are unit tested
- [x] Saving a near-duplicate returns "duplicate" (unit tested)
- [x] `removeNearDuplicates` keeps the earliest post and removes later copies from posts and search (unit tested)
- [x] The two known copies are removed from the real database. A backup is kept first

## Out of scope
- The same job written in different words (the three-recruiter case). This needs extracted job details and belongs with extraction.
- Linking copies to the original instead of dropping them

## Open questions
- None
