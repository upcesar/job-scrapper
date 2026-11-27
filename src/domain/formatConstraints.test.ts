import { test } from "node:test";
import assert from "node:assert/strict";
import { formatConstraints } from "./formatConstraints.js";

const at = new Date("2026-11-27T10:00:00.000Z");

test("says when there are none", () => {
  assert.equal(formatConstraints([]), "No constraints.");
});

test("shows every field of each row", () => {
  const text = formatConstraints([
    { id: 1, active: true, source: "seed", phrase: "90% remote", postId: null, note: null, createdAt: at },
    { id: 2, active: false, source: "ai", phrase: "onsite", postId: 7, note: "needs 2 to 8 words", createdAt: at },
  ]);
  const [first, second, total] = text.split("\n");

  for (const part of ["#1", " on ", "seed", " - ", "2026-11-27", "90% remote"]) assert.ok(first?.includes(part), part);
  for (const part of ["#2", " off ", "ai", "post #7", "onsite", "needs 2 to 8 words"]) assert.ok(second?.includes(part), part);
  assert.equal(total, "2 constraints.");
});
