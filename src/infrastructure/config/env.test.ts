import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadEnv, readLlmConfig } from "./env.js";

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
