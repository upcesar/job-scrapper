import { test } from "node:test";
import assert from "node:assert/strict";
import { argAfter, pickCommand } from "./cliArgs.js";

test("no command means capture", () => {
  assert.equal(pickCommand([]), null);
  assert.equal(pickCommand([".NET contracts"]), null);
  assert.equal(pickCommand(["--headed"]), null);
});

test("finds the one command among modifiers and values", () => {
  assert.equal(pickCommand(["--headed", "--saved-data"]), "--saved-data");
  assert.equal(pickCommand(["--mark", "3", "replied", "call Friday"]), "--mark");
});

test("the same command twice is still one command", () => {
  assert.equal(pickCommand(["--contacts", "--contacts"]), "--contacts");
});

test("two commands stop the run", () => {
  assert.throws(() => pickCommand(["--sync-contacts", "--saved-data"]), {
    message: "Use one command per run, got: --sync-contacts, --saved-data. Run them one after another, or use npm run outreach.",
  });
});

test("an unknown flag stops the run instead of being ignored", () => {
  assert.throws(() => pickCommand(["--sync-contacts", "--prepare"]), { message: "Unknown option --prepare." });
});

test("a mistyped command does not fall through to a LinkedIn capture", () => {
  assert.throws(() => pickCommand(["--sync-contact"]), { message: "Unknown option --sync-contact." });
});

test("argAfter reads the values after a flag", () => {
  const args = ["--mark", "3", "replied"];

  assert.equal(argAfter(args, "--mark"), "3");
  assert.equal(argAfter(args, "--mark", 2), "replied");
  assert.equal(argAfter(args, "--mark", 3), undefined);
});

test("argAfter ignores a following flag", () => {
  assert.equal(argAfter(["--contacts", "--headed"], "--contacts"), undefined);
});

test("argAfter without the flag", () => {
  assert.equal(argAfter(["--saved-data"], "--mark"), undefined);
});
