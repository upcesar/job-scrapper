import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeLearnedPhrase } from "./learnedPhrase.js";

const post = "Work Mode: 100% Onsite from day 1 in Austin. Remote teams. Mail hr@acme.io. #OnsiteJobs Hiring";
const judge = (raw: string, accepted: string[] = []) => judgeLearnedPhrase(raw, post, accepted);

test("a phrase from the post becomes active, normalized, without quotes or the final period", () => {
  assert.deepEqual(judge('"100% Onsite from day 1."'), { phrase: "100% onsite from day 1", active: true, note: null });
  assert.deepEqual(judge("100% Onsite from day 1."), { phrase: "100% onsite from day 1", active: true, note: null });
});

for (const [raw, note] of [
  ["", "no phrase given"],
  ["mail hr@acme.io", "holds an e-mail address"],
  ["onsite", "needs 2 to 8 words and at most 60 characters"],
  ["work mode: 100% onsite from day 1 in austin", "needs 2 to 8 words and at most 60 characters"],
  [`${"a".repeat(40)} ${"b".repeat(40)}`, "needs 2 to 8 words and at most 60 characters"],
  ["five days onsite", "not in the post"],
  ["#OnsiteJobs Hiring", "not in the post"],
] as const) {
  test(`left off: ${note} (${raw})`, () => {
    const judged = judge(raw);
    assert.deepEqual([judged.active, judged.note], [false, note]);
  });
}

test("a remote statement is never blocking", () => {
  const judged = judgeLearnedPhrase("from home", "You work from home", []);
  assert.deepEqual([judged.active, judged.note], [false, "part of a remote statement"]);
});

test("a phrase a remote post uses is left off", () => {
  const judged = judge("remote teams", ["Fully remote, you join remote teams."]);
  assert.deepEqual([judged.active, judged.note], [false, "found in a post judged remote"]);
});
