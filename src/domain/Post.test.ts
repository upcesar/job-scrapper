import { test } from "node:test";
import assert from "node:assert/strict";
import { Post } from "./Post.js";

const base = { source: "linkedin", externalId: "urn:1", body: "Software Developer (C#/.NET), remote" };

test("rejects empty body, source and external id", () => {
  assert.throws(() => Post.create({ ...base, body: "  " }), /body/);
  assert.throws(() => Post.create({ ...base, source: "" }), /source/);
  assert.throws(() => Post.create({ ...base, externalId: " " }), /external id/);
});

test("defaults optional fields", () => {
  const post = Post.create(base);
  assert.equal(post.authorName, null);
  assert.equal(post.reactions, 0);
});

test("content hash ignores case and whitespace", () => {
  const a = Post.create({ ...base, body: "NEW  FREELANCE\nOPPORTUNITY" });
  const b = Post.create({ ...base, externalId: "urn:2", body: "new freelance opportunity" });
  assert.equal(a.contentHash, b.contentHash);
});

test("content hash matches when only a trailing line differs", () => {
  const text = "NEW FREELANCE OPPORTUNITY: Software Developer (C#/.NET). Remote. 12 month contract. A professional services business needs a mid level developer for its technology delivery team. You'll build services and front ends that connect legacy systems to modern platforms. ";
  const company = Post.create({ ...base, externalId: "urn:2", body: text + "Message here or email me: x@y.com" });
  const recruiter = Post.create({ ...base, body: text });
  assert.equal(company.contentHash, recruiter.contentHash);
});

test("content hash differs for different posts", () => {
  const a = Post.create({ ...base, body: "Java developer wanted" });
  const b = Post.create({ ...base, body: "Python developer wanted" });
  assert.notEqual(a.contentHash, b.contentHash);
});

test("classifies itself as a job offer from its text", () => {
  const offer = Post.create({ ...base, body: "Hiring: .NET developer. Location: Remote. 5+ years required." });

  assert.equal(offer.jobOffer.isJobOffer, true);
  assert.equal(Post.create(base).jobOffer.isJobOffer, false);
});
