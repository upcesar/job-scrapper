import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDraftReview, type DraftReviewScreen } from "./formatDraftReview.js";

const SEPARATOR = "─".repeat(80);

const screen = (changes: Partial<DraftReviewScreen> = {}): DraftReviewScreen => ({
  index: 1,
  total: 2,
  to: "jobs@acme.io",
  contactName: "Acme team",
  language: "en",
  posts: [{ id: 302, url: null, body: "Hiring: Senior .NET Developer.\n\nSend your resume to jobs@acme.io" }],
  warnings: [],
  subject: "Senior .NET Developer",
  body: "Hi Acme team,\n\nWould a call work?",
  ...changes,
});

test("shows the post's full text between its line and the subject, closed by a separation line", () => {
  assert.equal(
    formatDraftReview(screen()),
    [
      "",
      SEPARATOR,
      "Draft 1 of 2 → jobs@acme.io (Acme team) [en]",
      "  post #302",
      "",
      "Hiring: Senior .NET Developer.\n\nSend your resume to jobs@acme.io",
      "",
      SEPARATOR,
      "",
      "Subject: Senior .NET Developer",
      "",
      "Hi Acme team,\n\nWould a call work?",
      "",
    ].join("\n"),
  );
});

test("shows each post's text under its own link or id, with one separation line after the last", () => {
  const output = formatDraftReview(
    screen({
      posts: [
        { id: 1, url: "https://example.com/post/1", body: "First post" },
        { id: 2, url: null, body: "Second post" },
      ],
    }),
  );

  assert.deepEqual(output.split("\n").slice(3, 11), [
    "  https://example.com/post/1",
    "",
    "First post",
    "",
    "  post #2",
    "",
    "Second post",
    "",
  ]);
  assert.equal(output.split("\n")[11], SEPARATOR);
  // The line that opens the draft and the one that closes the posts.
  assert.equal(output.split(SEPARATOR).length - 1, 2);
});

test("puts the warnings and the notice between the separation line and the subject", () => {
  const output = formatDraftReview(screen({ warnings: ["Remove emojis.", "Too long."], notice: "Address taken." }));

  assert.ok(output.includes(`${SEPARATOR}\n! Remove emojis.\n! Too long.\n! Address taken.\n\nSubject:`));
});

test("a draft whose post was deleted keeps one separation line, and a missing name shows as no name", () => {
  const lines = formatDraftReview(screen({ posts: [], contactName: null })).split("\n");

  assert.deepEqual(lines.slice(2, 6), [
    "Draft 1 of 2 → jobs@acme.io (no name) [en]",
    SEPARATOR,
    "",
    "Subject: Senior .NET Developer",
  ]);
});
