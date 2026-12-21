import { test } from "node:test";
import assert from "node:assert/strict";
import { isLinkedInPostUrl, linkedInPostLink } from "./linkedInPostLink.js";

test("accepts feed, group and short links", () => {
  for (const url of [
    "https://www.linkedin.com/feed/update/urn:li:ugcPost:7123/",
    "https://www.linkedin.com/feed/update/urn:li:groupPost:104-7123/",
    "https://lnkd.in/p/abC123",
  ]) {
    assert.deepEqual(linkedInPostLink(url), { url });
  }
  assert.equal(isLinkedInPostUrl("https://www.linkedin.com/feed/update/urn:li:groupPost:104-7123/"), true);
  assert.equal(isLinkedInPostUrl("https://lnkd.in/p/abC123"), false);
});

test("accepts a copied post link and drops the tracking", () => {
  assert.deepEqual(linkedInPostLink("https://www.linkedin.com/posts/jane-doe_hiring-activity-7123-AbCd?utm_source=share&rcm=x"), {
    url: "https://www.linkedin.com/posts/jane-doe_hiring-activity-7123-AbCd",
  });
});

test("accepts a copied link whose title has no words", () => {
  assert.deepEqual(linkedInPostLink("https://www.linkedin.com/posts/jane-doe_activity-7123-AbCd?utm_source=share"), {
    url: "https://www.linkedin.com/posts/jane-doe_activity-7123-AbCd",
  });
});

test("rejects anything that is not a single LinkedIn post", () => {
  for (const value of [
    undefined,
    "",
    "not a link",
    "https://lnkd.in/abc",
    "https://lnkd.in.evil.example/p/abc",
    "https://www.linkedin.com/in/jane-doe/",
    "https://www.linkedin.com/jobs/view/7123/",
    "https://evil.example/posts/a-activity-7123-x",
    "https://linkedin.com.evil.example/feed/update/urn:li:activity:7123/",
    "http://www.linkedin.com/feed/update/urn:li:activity:7123/",
  ]) {
    assert.throws(() => linkedInPostLink(value), { message: 'Usage: pnpm start --direct-link "<post link>"' });
  }
});
