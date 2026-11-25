import { test } from "node:test";
import assert from "node:assert/strict";
import { formatPostDetail } from "./formatPostDetail.js";
import { Post } from "./Post.js";

const full = Post.create({
  source: "linkedin",
  externalId: "urn:li:activity:1",
  body: "Hiring: .NET developer for our team in Austin. Location: Remote.\nContract, 6 months, C#.",
  authorName: "Sujit Sharma",
  authorHeadline: "Talent Acquisition",
  authorUrl: "https://www.linkedin.com/in/sujit",
  postUrl: "https://www.linkedin.com/feed/update/1",
  postedAt: new Date("2026-11-24T10:00:00Z"),
  reactions: 3,
  comments: 1,
  reposts: 0,
});

test("prints the header block, the contacts and the full text as stored", () => {
  const output = formatPostDetail({
    id: 178,
    post: full,
    contacts: [
      { id: 109, name: "Sujit Sharma", email: "sujit@acme.io" },
      { id: 110, name: null, email: "hr@acme.io" },
    ],
  });
  const lines = output.split("\n");

  assert.deepEqual(lines.slice(0, 9), [
    "post:       178",
    "author:     Sujit Sharma",
    "headline:   Talent Acquisition",
    "author url: https://www.linkedin.com/in/sujit",
    "post url:   https://www.linkedin.com/feed/update/1",
    "posted:     2026-11-24",
    "reactions:  3",
    "comments:   1",
    "reposts:    0",
  ]);
  assert.match(lines[9]!, /^language:   en$/);
  assert.match(lines[10]!, /^job offer:  yes \(.+\)$/);
  assert.deepEqual(lines.slice(11), [
    "contacts:",
    "  109 - Sujit Sharma - sujit@acme.io",
    "  110 - - - hr@acme.io",
    "",
    "Hiring: .NET developer for our team in Austin. Location: Remote.",
    "Contract, 6 months, C#.",
  ]);
});

test("missing fields print -, a missing date prints unknown, no contacts prints none", () => {
  const bare = Post.create({ source: "linkedin", externalId: "x", body: "Read every clause before signing." });

  const lines = formatPostDetail({ id: 5, post: bare, contacts: [] }).split("\n");

  assert.deepEqual(lines.slice(0, 6), [
    "post:       5",
    "author:     -",
    "headline:   -",
    "author url: -",
    "post url:   -",
    "posted:     unknown",
  ]);
  assert.equal(lines[10], "job offer:  no");
  assert.equal(lines[11], "contacts:   none");
  assert.deepEqual(lines.slice(12), ["", "Read every clause before signing."]);
});
