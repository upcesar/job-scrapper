# 016 – Plan

Spec: [spec.md](spec.md)

## Approach
`findDrafts` returns each post's full text next to its id and link. A pure function in `domain`, `formatDraftReview`, builds the review screen, and `TerminalDraftReviewer` prints what it returns. `ReviewDrafts`, `main.ts`, the editor file and sending do not change.

## Constitution check
- [x] Layering respected (domain → application → infrastructure)
- [x] No new external access
- [x] No credentials or scraped data committed (tests use made-up posts)

## Changes by layer
| Layer          | Files | Change |
| -------------- | ----- | ------ |
| domain         | `formatDraftReview.ts` (new) and its test | The screen layout |
| application    | `ContactRepository.ts` | `Draft.posts` becomes `DraftPost[]`, which adds `body` |
| infrastructure | `persistence/PrismaContactRepository.ts` and its test | `findDrafts` reads the body |
| infrastructure | `terminal/TerminalDraftReviewer.ts` | Prints `formatDraftReview(...)` |
| main.ts        | none  |        |
| docs           | `README.md`, `specs/README.md` | Describe the screen, mark 016 implemented |

## Interfaces

```ts
// application/ContactRepository.ts
export interface DraftPost extends ContactPostRef {
  body: string;
}
// Draft.posts: DraftPost[]. StoredContact.posts stays ContactPostRef[].

// domain/formatDraftReview.ts (declares its own input type: domain imports nothing from application)
export interface DraftReviewScreen {
  index: number;
  total: number;
  to: string;
  contactName: string | null;
  language: string;
  posts: { id: number; url: string | null; body: string }[];
  warnings: string[];
  notice?: string;
  subject: string;
  body: string;
}
export function formatDraftReview(screen: DraftReviewScreen): string;
```

The result has these lines, joined with `\n`, where `SEPARATOR` is `"─".repeat(80)`:

1. `""`, `SEPARATOR`
2. `Draft {index} of {total} → {to} ({contactName ?? "no name"}) [{language}]`
3. for each post: `  {url ?? "post #{id}"}`, `""`, the body, `""`
4. `SEPARATOR`
5. `! {warning}` for each warning, then `! {notice}` when there is one
6. `""`, `Subject: {subject}`, `""`, the draft body, `""`

`to`, `subject` and `body` come from the content on screen (it holds the user's edits); the rest comes from the draft.

## Testing strategy
- Unit: `formatDraftReview` (one post, two posts, warnings and notice, no posts).
- Repository: `findDrafts` returns the stored body with its line breaks; `StoredContact.posts` is unchanged (the existing tests cover that).
- By hand, on a temporary database: a scripted review that presses `e`, records the editor file, then quits.

## Review focus
- A draft whose post was deleted (`--remove-duplicates`) still shows, with one separation line. Pinned by a unit test.
- A long post scrolls the draft header off the screen. Accepted: the spec leaves shortening and paging out.

## Risks and alternatives
- Rejected: have `ReviewDrafts` fetch the bodies from `PostRepository`. It adds a dependency and wiring for one extra column that `findDrafts` already sits next to.
- Rejected: add `body` to `ContactPostRef`. Every contact listing would carry post texts it never prints.
