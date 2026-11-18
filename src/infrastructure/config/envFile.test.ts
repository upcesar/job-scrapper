import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEnvText, unknownKeys } from "./envFile.js";

test("a clean file passes", () => {
  const text =
    "﻿# AI settings\r\n\r\nexport LLM_MODEL=x\r\nK=\"a=b # c\"\r\nK2=v # comment\r\nK3='single'\r\nK4=`tick`\r\nEMPTY=\r\n";
  assert.deepEqual(checkEnvText(text), []);
});

test("UTF-16 is reported once", () => {
  const message = ".env is saved as UTF-16. Save it as UTF-8 (in PowerShell: Set-Content -Encoding utf8).";
  assert.deepEqual(checkEnvText("L\u0000L\u0000M\u0000=\u00001\u0000"), [{ line: 1, message }]);
  assert.deepEqual(checkEnvText("��L\u0000"), [{ line: 1, message }]);
});

test("a junk line", () => {
  assert.deepEqual(checkEnvText("A=1\nthis line is junk\n"), [{ line: 2, message: "Line 2 is not KEY=value." }]);
});

test("a key starting with a digit or containing a space", () => {
  assert.deepEqual(checkEnvText("1A=x"), [{ line: 1, message: "Line 1 is not KEY=value." }]);
  assert.deepEqual(checkEnvText("MY KEY=x"), [{ line: 1, message: "Line 1 is not KEY=value." }]);
});

for (const quote of ['"', "'", "`"]) {
  test(`an unclosed ${quote} quote`, () => {
    assert.deepEqual(checkEnvText(`LLM_MODEL=${quote}unclosed`), [
      { line: 1, message: "Line 1: the value of LLM_MODEL has no closing quote." },
    ]);
  });
}

test("a key set twice", () => {
  assert.deepEqual(checkEnvText("K=1\nK=2"), [{ line: 2, message: "Line 2: K is set twice; the last value is used." }]);
});

test("messages never contain values", () => {
  for (const problem of checkEnvText('SMTP_PASS="s3cret\njunk s3cret')) {
    assert.ok(!problem.message.includes("s3cret"), problem.message);
  }
});

test("unknownKeys suggests a close known key", () => {
  const known = ["LLM_API_KEY", "LLM_MODEL", "SMTP_PASS"];
  assert.deepEqual(unknownKeys(["LLM_APIKEY"], known), ["LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?"]);
  assert.deepEqual(unknownKeys(["FOO_BAR"], known), ["FOO_BAR: unknown setting."]);
  assert.deepEqual(unknownKeys(["LLM_MODEL"], known), []);
});

test("a # inside an unquoted value is reported, a spaced comment is not", () => {
  assert.deepEqual(checkEnvText("SMTP_PASS=Xy7#k2\nK=v # comment\nQ=\"a#b\""), [
    { line: 1, message: "Line 1: the value of SMTP_PASS contains #; everything from it on is ignored. Put the value in quotes." },
  ]);
});
