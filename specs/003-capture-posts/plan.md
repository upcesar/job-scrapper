# 003 – Plan

Spec: [spec.md](spec.md)

## Approach
The browser side only reads raw strings from each post box (`RawPostBox`). A pure parser turns them into `Post`s, so the fragile, LinkedIn-specific logic can be unit tested without a browser. A `CapturePosts` use case opens the search, collects posts through the `SearchPage` port and saves them through `PostRepository`.

## Constitution check
- [x] Layering respected (domain → application → infrastructure)
- [x] New external access sits behind a port (`SearchPage.collectPosts`, `PostRepository.findAll`)
- [x] No credentials or scraped data committed (`data/` is git-ignored)

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| domain         | –     | None. `Post` already has every field except author URL, which is added |
| application    | `SearchPage.ts`, `PostRepository.ts`, `CapturePosts.ts` | Add `collectPosts` and `findAll`. `CapturePosts` replaces `OpenSearch` |
| infrastructure | `linkedin/linkedInPostBox.ts`, `linkedin/LinkedInSearchPage.ts`, `persistence/SqlitePostRepository.ts` | Parser, scroll and collect, `findAll`, `author_url` column |
| main.ts        | `main.ts` | Pick capture or `--saved-data`, print results |

## Testing strategy
Unit: parser, `CapturePosts` with fakes, `findAll`. Manual: one real run plus `--saved-data`.

## Risks and alternatives
- LinkedIn changes its markup often. All selectors live in `LinkedInSearchPage.ts` and all text rules in `linkedInPostBox.ts`, so a markup change touches only those two files.
- The external id is LinkedIn's opaque card key. If it changes between sessions, the content hash from spec 002 still catches the duplicate.
