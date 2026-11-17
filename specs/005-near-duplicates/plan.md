# 005 – Plan

Spec: [spec.md](spec.md)

## Approach
A pure `isNearDuplicate(a, b)` in `domain/` holds the rule. `SqlitePostRepository.save` compares the new post with the stored bodies inside the save transaction. `removeNearDuplicates()` walks posts oldest first and deletes later copies from `posts` and `posts_fts`. `main.ts` adds `--remove-duplicates`.

## Constitution check
- [x] Layering respected (the rule is in domain, the storage in infrastructure)
- [x] New external access sits behind a port (`PostRepository.removeNearDuplicates`)
- [x] No scraped data committed

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| domain         | `nearDuplicate.ts` | Phrase overlap rule |
| application    | `PostRepository.ts` | `removeNearDuplicates()` |
| infrastructure | `persistence/SqlitePostRepository.ts` | Check on save. Cleanup |
| main.ts        | `main.ts` | `--remove-duplicates` |

## Testing strategy
Unit: the rule on the measured cases, the save check, cleanup. Manual: back up `data/posts.db`, run the cleanup, check the two known copies are gone.

## Risks and alternatives
- Saving compares against every stored post. That is fine for thousands of posts. Revisit (with MinHash or stored phrases) if it gets slow.
- Jaccard similarity was rejected: it scores a reshare with an added line (0.54) below two different posts (0.56). Overlap measured against the shorter post doesn't have that problem.
