# 006 – Plan

Spec: [spec.md](spec.md)

## Approach
`domain/jobOfferRules.ts` holds the dictionary as regular expressions per category, plus the exclusions. `domain/classifyPost.ts` normalizes the text, collects signals and applies the rule. `Post.jobOffer` exposes the result like `contentHash`, so `CapturePosts` and the repository need no extra wiring. The repository stores the result on insert, adds the columns to old databases (and classifies them once), and offers `reclassify()`. A dev script in `scripts/` compares the rule with local labels.

## Constitution check
- [x] Layering respected (the rule is in domain, storage in infrastructure)
- [x] New external access sits behind a port (`PostRepository.reclassify`)
- [x] No scraped data or labels committed (`data/` is git-ignored)
- [x] `main.ts` stays the only composition root. `scripts/check-classifier.ts` is a dev tool, not part of the app

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| domain         | `jobOfferRules.ts`, `classifyPost.ts`, `Post.ts` | Dictionary, rule, `post.jobOffer` |
| application    | `PostRepository.ts`, `CapturePosts.ts` | `reclassify()`. `savedJobOffers` in the summary |
| infrastructure | `persistence/SqlitePostRepository.ts` | Columns, migration, store on insert, reclassify |
| main.ts        | `main.ts` | `--reclassify`, `--jobs`, signals in the listing |
| scripts        | `scripts/check-classifier.ts` | Compare with `data/labels.json` |

## Testing strategy
Unit: categories, word boundaries, exclusions, Unicode, the decision rule, storing on save, migrating an old database. Local: `check:classifier` on the 130 labelled posts must reproduce the SQL query's result.

## Risks and alternatives
- The rule was tuned on the same 130 posts it is checked against, so expect some errors on new posts. `check:classifier` is how to catch them as labels grow.
- Classifying on read instead of storing was rejected. A stored flag lets SQL, tracking and extraction share one answer.
