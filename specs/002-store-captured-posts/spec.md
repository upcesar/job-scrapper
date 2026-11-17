# 002 – Store captured posts

- **Status:** Approved
- **Created:** 2026-11-16

## Summary
Persist captured LinkedIn posts in a local SQLite database, without duplicates, and search them by keyword. Capturing posts from the page is a separate feature.

## Motivation
Search results change every day. Storing posts lets the user filter and search them later. The same job is often posted twice (by the recruiter and by the company page), so duplicates must not pile up.

## Decision
Relational store (SQLite, built-in `node:sqlite`) with FTS5 for keyword search. A document store is not needed because posts share one shape. A vector index is deferred until keyword search proves too weak.

## Requirements
- **FR-1:** A post has a source, an external id, a body, and optionally author name, headline, URL, posted date and reaction/comment/repost counts.
- **FR-2:** Posts with an empty body, source or external id are rejected.
- **FR-3:** Saving a post with the same source and external id is a duplicate and stores nothing.
- **FR-4:** Saving a post whose text matches an already stored post is a duplicate. Text is compared by a hash of the first 200 characters after lowercasing and collapsing whitespace, so a copy with an extra trailing line (such as a contact line) still matches.
- **FR-5:** Posts can be searched by keyword across body and author name.
- **FR-6:** The database file lives in `data/` and is git-ignored.

## Acceptance criteria
- [x] Same source and external id is stored once
- [x] Recruiter and company copies with the same opening text are stored once
- [x] Keyword search finds a stored post and ignores others
- [x] Search input with special characters does not break the query
- [x] Tests use an in-memory database

## Out of scope
- Extracting posts from the LinkedIn page
- Extracting structured fields (role, stack, duration) from the text
- Vector search
- Post status tracking (new, applied, ignored)

## Open questions
- Resolved in [005](../005-near-duplicates/spec.md): the 200-character check missed reworded copies on real data, so a phrase-overlap check was added alongside it.
