import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EnvFileError, loadEnv, readLlmConfig } from "./env.js";

const full = { LLM_PROVIDER: " anthropic ", LLM_MODEL: "claude-haiku-5-5", LLM_API_KEY: "k" };

test("reads the three values, trimmed", () => {
  assert.deepEqual(readLlmConfig(full), { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" });
});

test("names the first missing value", () => {
  const { LLM_MODEL: _, ...withoutModel } = full;
  assert.throws(() => readLlmConfig(withoutModel), {
    message: 'Missing LLM_MODEL in .env. See "Settings (.env)" in the README.',
  });
  assert.throws(() => readLlmConfig({ ...full, LLM_API_KEY: "  " }), {
    message: 'Missing LLM_API_KEY in .env. See "Settings (.env)" in the README.',
  });
});

test("never echoes a secret", () => {
  try {
    readLlmConfig({ LLM_PROVIDER: "anthropic", LLM_API_KEY: "sk-secret-123" });
    assert.fail("expected an error");
  } catch (error) {
    assert.ok(!(error as Error).message.includes("sk-secret-123"));
  }
});

test("loadEnv without a file does nothing", () => {
  assert.doesNotThrow(() => loadEnv(join(tmpdir(), "no-such-job-scrapper.env")));
});

test("loadEnv reads a file", () => {
  const file = join(mkdtempSync(join(tmpdir(), "env-")), ".env");
  writeFileSync(file, "JOB_SCRAPPER_TEST_VALUE=42\n");
  try {
    loadEnv(file);
    assert.equal(process.env.JOB_SCRAPPER_TEST_VALUE, "42");
  } finally {
    delete process.env.JOB_SCRAPPER_TEST_VALUE;
  }
});

// Spec 010: the bootstrap guard.
const tempDir = () => mkdtempSync(join(tmpdir(), "env-guard-"));
const envFile = (content: string | Buffer) => {
  const file = join(tempDir(), ".env");
  writeFileSync(file, content);
  return file;
};

test("a folder named .env is a clear error", () => {
  assert.throws(() => loadEnv(tempDir(), {}), (error: Error) => {
    assert.ok(error instanceof EnvFileError);
    assert.equal(error.message, "Could not read .env: EISDIR.");
    return true;
  });
});

test("a UTF-16 file is a clear error", () => {
  const file = envFile(Buffer.from("﻿LLM_MODEL=x", "utf16le"));
  assert.throws(() => loadEnv(file, {}), (error: Error) => error instanceof EnvFileError && /saved as UTF-16/.test(error.message));
});

test("broken lines are all listed and nothing is applied", () => {
  const env: Record<string, string | undefined> = {};
  const file = envFile('A_TEST=1\njunk\nB_TEST="open');
  assert.throws(() => loadEnv(file, env), (error: Error) => {
    assert.ok(error instanceof EnvFileError);
    assert.match(error.message, /Line 2 is not KEY=value\./);
    assert.match(error.message, /Line 3: the value of B_TEST has no closing quote\./);
    return true;
  });
  assert.equal(env.A_TEST, undefined);
});

test("a UTF-8 BOM no longer hides the first key", () => {
  const env: Record<string, string | undefined> = {};
  loadEnv(envFile("﻿JS_BOM_TEST=ok\n"), env);
  assert.equal(env.JS_BOM_TEST, "ok");
});

test("existing values win", () => {
  const env: Record<string, string | undefined> = { K_TEST: "shell" };
  loadEnv(envFile("K_TEST=file\n"), env);
  assert.equal(env.K_TEST, "shell");
});

test("unknown and duplicate keys come back as warnings and still load", () => {
  const env: Record<string, string | undefined> = {};
  const warnings = loadEnv(envFile("LLM_APIKEY=x\nLLM_MODEL=a\nLLM_MODEL=b\n"), env);
  assert.deepEqual(warnings, [
    "Line 3: LLM_MODEL is set twice; the last value is used.",
    "LLM_APIKEY: unknown setting. Did you mean LLM_API_KEY?",
  ]);
  assert.equal(env.LLM_APIKEY, "x");
  assert.equal(env.LLM_MODEL, "b");
});

test("no secret in a file error", () => {
  const file = envFile('SMTP_PASS="hunter2\n');
  assert.throws(() => loadEnv(file, {}), (error: Error) => !error.message.includes("hunter2"));
});
