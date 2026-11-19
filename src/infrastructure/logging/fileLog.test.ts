import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logFilePath, stderrAndFile } from "./fileLog.js";

const tempDir = () => mkdtempSync(join(tmpdir(), "logs-"));

test("the log file is one per UTC day in the folder", () => {
  assert.equal(logFilePath("logs", new Date("2026-11-19T01:31:56Z")), join("logs", "2026-11-19.txt"));
});

test("each line goes to stderr and is appended to the file, creating the folder", () => {
  const path = join(tempDir(), "logs", "2026-11-19.txt");
  const stderr: string[] = [];
  const write = stderrAndFile(path, (text) => stderr.push(text));

  write("first");
  write("second");

  assert.deepEqual(stderr, ["first\n", "second\n"]);
  assert.equal(readFileSync(path, "utf8"), "first\nsecond\n");
});

test("a file that cannot be written leaves stderr working and warns once", () => {
  const blocker = join(tempDir(), "not-a-folder");
  writeFileSync(blocker, "");
  const stderr: string[] = [];
  const write = stderrAndFile(join(blocker, "2026-11-19.txt"), (text) => stderr.push(text));

  write("first");
  write("second");

  assert.equal(stderr.filter((text) => text.startsWith("Could not write the log file")).length, 1);
  assert.deepEqual(stderr.filter((text) => !text.startsWith("Could not")), ["first\n", "second\n"]);
});
