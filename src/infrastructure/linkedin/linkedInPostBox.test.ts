import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCount, parsePostBox, type RawPostBox } from "./linkedInPostBox.js";

const now = new Date("2026-11-17T12:00:00Z");

// Shaped like a real box from the search results page.
const box: RawPostBox = {
  componentKey: "update-card-focusLfeDdjmktbACEcFi70M13X9JZKR-a6Iraf6CPsfvM_I",
  menuLabel: "Open control menu for post by Ryan Partlan",
  authorUrl: "https://www.linkedin.com/in/ryan-partlan-45334821b/?miniProfileUrn=x",
  headerLines: ["Ryan Partlan", "• 3rd+", "Information Technology Recruiter at A-Line Staffing Solutions", "4d"],
  body: "  NOW HIRING: Senior Full-Stack .NET / React Developer – 100% Remote!\n",
  reactions: "33",
  comments: "7",
  reposts: "​",
  translationId: null,
};

test("extracts the post fields from a box", () => {
  const post = parsePostBox(box, now);

  assert.equal(post?.source, "linkedin");
  assert.equal(post?.externalId, "LfeDdjmktbACEcFi70M13X9JZKR-a6Iraf6CPsfvM_I");
  assert.equal(post?.authorName, "Ryan Partlan");
  assert.equal(post?.authorUrl, "https://www.linkedin.com/in/ryan-partlan-45334821b/");
  assert.equal(post?.authorHeadline, "Information Technology Recruiter at A-Line Staffing Solutions");
  assert.equal(post?.body, "NOW HIRING: Senior Full-Stack .NET / React Developer – 100% Remote!");
  assert.equal(post?.postedAt?.toISOString(), "2026-11-13T12:00:00.000Z");
  assert.deepEqual([post?.reactions, post?.comments, post?.reposts], [33, 7, 0]);
  assert.equal(post?.postUrl, null);
});

test("builds the post URL when the page exposes the post id", () => {
  const post = parsePostBox(
    {
      ...box,
      translationId:
        "translatable-commentary-FeTranslationUrn(contentUrnUgcPostUrn=ContentUrnUgcPostUrn(userGeneratedContentPostUrn=UserGeneratedContentPostUrn(userGeneratedContentId=7526724436025335808)), detectedLocale=, targetLocale=en)",
    },
    now,
  );

  assert.equal(post?.postUrl, "https://www.linkedin.com/feed/update/urn:li:ugcPost:7526724436025335808/");
});

test("reads relative times in every unit", () => {
  const postedAt = (time: string) => parsePostBox({ ...box, headerLines: ["Ryan Partlan", time] }, now)?.postedAt?.toISOString();

  assert.equal(postedAt("30m"), "2026-11-17T11:30:00.000Z");
  assert.equal(postedAt("5h •"), "2026-11-17T07:00:00.000Z");
  assert.equal(postedAt("2w"), "2026-11-03T12:00:00.000Z");
  assert.equal(postedAt("2mo • Edited"), "2026-09-18T12:00:00.000Z");
  assert.equal(postedAt("1yr"), "2025-11-17T12:00:00.000Z");
});

test("falls back to the first header line for the author name", () => {
  const post = parsePostBox({ ...box, menuLabel: null, headerLines: ["Turnkey Search", "1,204 followers", "3d"] }, now);

  assert.equal(post?.authorName, "Turnkey Search");
  assert.equal(post?.authorHeadline, "1,204 followers");
});

test("missing header data gives nulls, not errors", () => {
  const post = parsePostBox({ ...box, menuLabel: null, authorUrl: null, headerLines: [] }, now);

  assert.equal(post?.authorName, null);
  assert.equal(post?.authorUrl, null);
  assert.equal(post?.authorHeadline, null);
  assert.equal(post?.postedAt, null);
});

test("drops the trailing '… more' button label from the body", () => {
  const post = parsePostBox({ ...box, body: "Hiring a .NET dev.\nRemote.\n… more" }, now);

  assert.equal(post?.body, "Hiring a .NET dev.\nRemote.");
});

test("skips a box without text", () => {
  assert.equal(parsePostBox({ ...box, body: " \n " }, now), null);
});

test("parses counts", () => {
  assert.equal(parseCount("1,234"), 1234);
  assert.equal(parseCount("1.2K"), 1200);
  assert.equal(parseCount("3M"), 3_000_000);
  assert.equal(parseCount("​"), 0);
  assert.equal(parseCount(""), 0);
});
