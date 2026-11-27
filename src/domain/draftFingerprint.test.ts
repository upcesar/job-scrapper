import { test } from "node:test";
import assert from "node:assert/strict";
import { draftFingerprint } from "./draftFingerprint.js";

const prompt = { system: "rules", user: "post", resumePdf: "JVBERg==" };

test("equal inputs give the same SHA-256 hex", () => {
  assert.match(draftFingerprint(prompt, "Alex"), /^[0-9a-f]{64}$/);
  assert.equal(draftFingerprint({ ...prompt }, "Alex"), draftFingerprint(prompt, "Alex"));
});

test("any changed input changes it", () => {
  const base = draftFingerprint(prompt, "Alex");
  for (const changed of [
    draftFingerprint({ ...prompt, system: "other rules" }, "Alex"),
    draftFingerprint({ ...prompt, user: "other post" }, "Alex"),
    draftFingerprint({ ...prompt, resumePdf: "other" }, "Alex"),
    draftFingerprint({ system: "rules", user: "post" }, "Alex"),
    draftFingerprint(prompt, "Alex Doe"),
  ]) {
    assert.notEqual(changed, base);
  }
});
