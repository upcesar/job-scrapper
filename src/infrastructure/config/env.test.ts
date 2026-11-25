import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkResume, EnvFileError, loadEnv, readLlmConfig, readSameCompanyDays, readSendConfig } from "./env.js";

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

// Spec 010: send settings.
const sendEnv = {
  SMTP_USER: "alex@example.com",
  SMTP_PASS: "hunter2",
  MAIL_FROM_NAME: " Alex Doe ",
  RESUME_PATH: "artifacts/cv.pdf",
};

test("readSendConfig reads every value", () => {
  const env = { ...sendEnv, SMTP_HOST: "smtp.example.com", SMTP_PORT: "587", SEND_DAILY_CAP: "20", SEND_HOURLY_CAP: "5", SEND_DELAY_MIN_S: "10", SEND_DELAY_MAX_S: "20" };
  assert.deepEqual(readSendConfig(env), {
    smtp: { host: "smtp.example.com", port: 587, user: "alex@example.com", pass: "hunter2" },
    fromName: "Alex Doe",
    resumePath: "artifacts/cv.pdf",
    caps: { daily: 20, hourly: 5 },
    delay: { minS: 10, maxS: 20 },
  });
});

test("readSendConfig defaults the optional values", () => {
  const config = readSendConfig(sendEnv);
  assert.deepEqual(config.smtp, { host: "smtp.hostinger.com", port: 465, user: "alex@example.com", pass: "hunter2" });
  assert.deepEqual(config.caps, { daily: 15, hourly: 10 });
  assert.deepEqual(config.delay, { minS: 30, maxS: 90 });
});

test("readSendConfig names the first missing required value", () => {
  const { SMTP_PASS: _, ...withoutPass } = sendEnv;
  assert.throws(() => readSendConfig(withoutPass), { message: 'Missing SMTP_PASS in .env. See "Settings (.env)" in the README.' });
  assert.throws(() => readSendConfig({}), { message: 'Missing SMTP_USER in .env. See "Settings (.env)" in the README.' });
});

test("readSendConfig checks typed values without echoing them", () => {
  const cases: [Record<string, string>, string][] = [
    [{ SMTP_PORT: "abc" }, "SMTP_PORT must be a whole number from 1 to 65535."],
    [{ SMTP_PORT: "70000" }, "SMTP_PORT must be a whole number from 1 to 65535."],
    [{ SEND_DAILY_CAP: "0" }, "SEND_DAILY_CAP must be a whole number of at least 1."],
    [{ SEND_DAILY_CAP: "1.5" }, "SEND_DAILY_CAP must be a whole number of at least 1."],
    [{ SEND_DELAY_MIN_S: "90", SEND_DELAY_MAX_S: "30" }, "SEND_DELAY_MIN_S must not be greater than SEND_DELAY_MAX_S."],
    [{ SMTP_USER: "notanemail" }, "SMTP_USER must be an e-mail address."],
  ];
  for (const [extra, message] of cases) {
    assert.throws(() => readSendConfig({ ...sendEnv, ...extra }), (error: Error) => {
      assert.equal(error.message, message);
      assert.ok(!error.message.includes("hunter2") && !error.message.includes("abc"));
      return true;
    });
  }
});

test("checkResume accepts a small PDF", () => {
  const path = join(tempDir(), "cv.pdf");
  writeFileSync(path, "%PDF-1.4");
  assert.deepEqual(checkResume(path), { path, fileName: "cv.pdf" });
});

test("checkResume explains what is wrong", () => {
  const dir = tempDir();
  const missing = join(dir, "nope.pdf");
  assert.throws(() => checkResume(missing), { message: `Resume not found at ${missing}. Set RESUME_PATH in .env.` });

  const docx = join(dir, "cv.docx");
  writeFileSync(docx, "x");
  assert.throws(() => checkResume(docx), { message: `The resume must be a PDF: ${docx}.` });

  const big = join(dir, "big.pdf");
  writeFileSync(big, Buffer.alloc(6 * 1024 * 1024));
  assert.throws(() => checkResume(big), { message: `The resume is larger than 5 MB: ${big}.` });
});

test("a value cut at # is a warning, not an error", () => {
  const path = join(tempDir(), ".env");
  writeFileSync(path, "SMTP_PASS=Xy7#k2\n");
  const env: Record<string, string | undefined> = {};
  assert.deepEqual(loadEnv(path, env), [
    "Line 1: the value of SMTP_PASS contains #; everything from it on is ignored. Put the value in quotes.",
  ]);
  assert.equal(env.SMTP_PASS, "Xy7");
});

test("SAME_COMPANY_DAYS defaults to 30, accepts 0 and whole numbers, and rejects anything else by name", () => {
  assert.equal(readSameCompanyDays({}), 30);
  assert.equal(readSameCompanyDays({ SAME_COMPANY_DAYS: " " }), 30);
  assert.equal(readSameCompanyDays({ SAME_COMPANY_DAYS: "0" }), 0);
  assert.equal(readSameCompanyDays({ SAME_COMPANY_DAYS: "14" }), 14);
  for (const bad of ["abc", "-1", "1.5", "99999"]) {
    assert.throws(() => readSameCompanyDays({ SAME_COMPANY_DAYS: bad }), { message: /^SAME_COMPANY_DAYS must be a whole number/ }, bad);
  }
});
