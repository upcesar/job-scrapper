# 007 – Plan

Spec: [spec.md](spec.md)

## Approach
`CapturePosts` skips posts whose `post.jobOffer.isJobOffer` is false before calling `save`, and logs them. `SqlitePostRepository.removeNonJobOffers()` deletes stored posts that the current rule rejects, from `posts` and `posts_fts`. `main.ts` adds `--remove-non-job-offers`, drops `--jobs`, and prints signals. `scripts/check-classifier.ts` reads an optional database path.

## Constitution check
- [x] Layering respected (the decision is in the use case, through the domain rule)
- [x] New external access sits behind a port (`PostRepository.removeNonJobOffers`)
- [x] No scraped data committed (the snapshot and backup live in the git-ignored `data/`)

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| application    | `CapturePosts.ts`, `PostRepository.ts` | Skip non-offers, new summary. `removeNonJobOffers()` port |
| infrastructure | `persistence/SqlitePostRepository.ts` | `removeNonJobOffers()` |
| main.ts        | `main.ts` | `--remove-non-job-offers`, drop `--jobs`, print signals |
| scripts        | `scripts/check-classifier.ts` | Optional database path |

## Testing strategy
Unit: `CapturePosts` discards and counts non-offers, and the repository cleanup. Manual: back up and snapshot `data/posts.db`, run the cleanup, check that 91 offers remain, then run `check:classifier` on the snapshot.

## Risks and alternatives
- Missed offers are lost silently. Mitigated by debug logs and the labelled snapshot. A "discarded" table was rejected for now (YAGNI).
- Filtering inside the repository was rejected: storage shouldn't make business decisions, and its tests store non-offer fixtures on purpose.
