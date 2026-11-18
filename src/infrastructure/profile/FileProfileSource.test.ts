import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileProfileSource } from "./FileProfileSource.js";

test("reads an existing file", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "profile-")), "profile.md");
  writeFileSync(path, "## Skills\nC#\n");

  assert.equal(await new FileProfileSource(path).load(), "## Skills\nC#\n");
});

test("a missing file says how to create it", async () => {
  const path = join(tmpdir(), "no-such-dir-job-scrapper", "profile.md");

  await assert.rejects(new FileProfileSource(path).load(), {
    message: `Profile ${path} not found. Copy profile.example.md there and fill it in.`,
  });
});
