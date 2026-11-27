import { test } from "node:test";
import assert from "node:assert/strict";
import { formatContactPosts } from "./formatContactPosts.js";

const contact = { id: 109, name: "Sujit Sharma", email: "sujit@acme.io" };

test("prints the contact line, the count and an aligned table with the post id first, newest first", () => {
  const output = formatContactPosts({
    ...contact,
    posts: [
      { id: 151, postedAt: new Date("2026-11-12T08:00:00Z"), body: "Hiring: .NET developer for our team in Austin, starting next month, fully remote" },
      { id: 178, postedAt: new Date("2026-11-20T10:00:00Z"), body: "We are hiring a senior .NET developer to join us" },
    ],
  });

  assert.equal(
    output,
    [
      "contact: 109 - Sujit Sharma - sujit@acme.io",
      "",
      "2 Posts:",
      "| post id | post date  | post description                                                |",
      "|---------|------------|-----------------------------------------------------------------|",
      "| 178     | 2026-11-20 | We are hiring a senior .NET developer to join us                |",
      "| 151     | 2026-11-12 | Hiring: .NET developer for our team in Austin, starting next... |",
    ].join("\n"),
  );
});

test("one post says Post, a short post is shown whole, no date says unknown, no name says -", () => {
  const output = formatContactPosts({
    id: 5,
    name: null,
    email: "a@b.io",
    posts: [{ id: 3, postedAt: null, body: "Hiring a .NET dev" }],
  });

  assert.equal(
    output,
    [
      "contact: 5 - - - a@b.io",
      "",
      "1 Post:",
      "| post id | post date | post description  |",
      "|---------|-----------|-------------------|",
      "| 3       | unknown   | Hiring a .NET dev |",
    ].join("\n"),
  );
});

test("undated posts come last", () => {
  const output = formatContactPosts({
    ...contact,
    posts: [
      { id: 1, postedAt: null, body: "undated one" },
      { id: 2, postedAt: new Date("2026-01-02T00:00:00Z"), body: "dated one" },
    ],
  });
  const rows = output.split("\n").slice(-2);
  assert.ok(rows[0]!.includes("2026-01-02"));
  assert.ok(rows[1]!.includes("unknown"));
});

test("a contact with no posts prints the contact line and No post found, with no count or table", () => {
  assert.equal(formatContactPosts({ ...contact, posts: [] }), "contact: 109 - Sujit Sharma - sujit@acme.io\n\nNo post found");
});
