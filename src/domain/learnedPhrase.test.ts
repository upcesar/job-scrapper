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

// From the final review: short phrases that would block good remote posts at capture.
for (const [raw, body] of [
  ["hybrid work", "Hybrid work, 3 days in Austin"],
  ["hybrid role", "Hybrid role in Austin"],
  ["remote position", "This is not a remote position"],
  ["remote within", "Remote within the US, but hybrid required"],
  ["work mode: hybrid", "Work Mode: Hybrid"],
  ["100% remote interview", "A 100% remote interview, then the office"],
] as const) {
  test(`left off: names remote or hybrid work without ruling it out (${raw})`, () => {
    assert.equal(judgeLearnedPhrase(raw, body, []).active, false);
  });
}

for (const [raw, body] of [
  ["not a remote position", "This is not a remote position"],
  ["non-remote role", "A non-remote role"],
  ["occasional remote days", "Office based, occasional remote days"],
  ["40% remote", "Mode: 40% remote"],
  ["5 days onsite", "5 days onsite"],
] as const) {
  test(`switched on: rules remote work out (${raw})`, () => {
    assert.deepEqual(judgeLearnedPhrase(raw, body, []), { phrase: raw, active: true, note: null });
  });
}

for (const [raw, body] of [
  ["location: austin", "Location: Austin, TX"],
  ["work location: albany", "Work Location: Albany, NY"],
] as const) {
  test(`left off: names a location (${raw})`, () => {
    const judged = judgeLearnedPhrase(raw, body, []);
    assert.deepEqual([judged.active, judged.note], [false, "names a location"]);
  });
}
