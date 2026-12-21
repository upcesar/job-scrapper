import { test } from "node:test";
import assert from "node:assert/strict";
import { argAfter, COMMAND_FLAGS, CONTACT_USAGE, HELP_TEXT, parseContactRef, pickCommand, wantsHelp, withoutSeparator } from "./cliArgs.js";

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
    message: "Use one command per run, got: --sync-contacts, --saved-data. Run them one after another, or use pnpm outreach.",
  });
});

test("an unknown flag stops the run instead of being ignored", () => {
  assert.throws(() => pickCommand(["--sync-contacts", "--follow-up"]), { message: "Unknown option --follow-up." });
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

test("the sending commands are commands", () => {
  assert.equal(pickCommand(["--send"]), "--send");
  assert.equal(pickCommand(["--outbox"]), "--outbox");
  assert.equal(pickCommand(["--outbox-resolve", "3", "sent"]), "--outbox-resolve");
  assert.equal(pickCommand(["--test-email", "me@example.com"]), "--test-email");
  assert.throws(() => pickCommand(["--send", "--outbox"]), {
    message: "Use one command per run, got: --send, --outbox. Run them one after another, or use pnpm outreach.",
  });
});

test("--help, -h and ? ask for help, wherever they are", () => {
  assert.equal(wantsHelp(["--help"]), true);
  assert.equal(wantsHelp(["-h"]), true);
  assert.equal(wantsHelp(["?"]), true);
  assert.equal(wantsHelp(["--send", "--help"]), true);
  assert.equal(wantsHelp([]), false);
  assert.equal(wantsHelp(["react remote"]), false);
});

test("the help lists every command and modifier", () => {
  for (const flag of [...COMMAND_FLAGS, "--headed", "--help", "pnpm outreach"]) {
    assert.ok(HELP_TEXT.includes(flag), `help is missing ${flag}`);
  }
});

test("--test-llm is a command", () => {
  assert.equal(pickCommand(["--test-llm"]), "--test-llm");
});

test("--approve-all is a command", () => {
  assert.equal(pickCommand(["--approve-all"]), "--approve-all");
});

test("a bare -- (npm's separator, passed through by pnpm) is ignored", () => {
  assert.deepEqual(withoutSeparator(["--", "--mark", "3", "replied"]), ["--mark", "3", "replied"]);
  assert.equal(pickCommand(withoutSeparator(["--", "--send"])), "--send");
  assert.deepEqual(withoutSeparator(["react remote"]), ["react remote"]);
});

test("--contact reads a whole number as an id", () => {
  assert.deepEqual(parseContactRef("42"), { id: 42 });
  assert.deepEqual(parseContactRef(" 7 "), { id: 7 });
});

test("--contact reads text with an @ as an address, trimmed and lower-case", () => {
  assert.deepEqual(parseContactRef("anna@acme.io"), { email: "anna@acme.io" });
  assert.deepEqual(parseContactRef("  Anna@Acme.IO "), { email: "anna@acme.io" });
});

for (const bad of [undefined, "", "anna", "0", "-3", "1.5", "anna @acme.io"]) {
  test(`--contact refuses ${JSON.stringify(bad)} with the usage line`, () => {
    assert.throws(() => parseContactRef(bad), { message: CONTACT_USAGE });
  });
}

test("--mark reuses the contact reference with its own usage line", () => {
  assert.deepEqual(parseContactRef("Anna@Acme.io", "Usage: mark"), { email: "anna@acme.io" });
  assert.throws(() => parseContactRef("anna", "Usage: mark"), { message: "Usage: mark" });
});

test("--posts is a modifier of --contact and an error anywhere else", () => {
  assert.equal(pickCommand(["--contact", "5", "--posts"]), "--contact");
  assert.equal(pickCommand(["--posts", "--contact", "a@b.io"]), "--contact");
  for (const args of [["--posts"], ["--sync-contacts", "--posts"], ["--contacts", "--posts"]]) {
    assert.throws(() => pickCommand(args), { message: "Usage: pnpm start --contact <id|email> --posts" });
  }
});

test("--post is its own command, distinct from the --posts modifier", () => {
  assert.equal(pickCommand(["--post", "178"]), "--post");
  assert.throws(() => pickCommand(["--post", "5", "--contact", "3"]), { message: /one command per run/i });
  assert.throws(() => pickCommand(["--post", "5", "--posts"]), { message: "Usage: pnpm start --contact <id|email> --posts" });
});

test("the constraint commands are commands", () => {
  assert.equal(pickCommand(["--constraints"]), "--constraints");
  assert.equal(pickCommand(["--constraint-add", "5 days onsite"]), "--constraint-add");
  assert.equal(pickCommand(["--constraint-set", "3", "off"]), "--constraint-set");
});

test("--sent takes --success or --failed (spec 018)", () => {
  assert.equal(pickCommand(["--sent"]), "--sent");
  assert.equal(pickCommand(["--sent", "--success"]), "--sent");
  assert.equal(pickCommand(["--failed", "--sent"]), "--sent");
  assert.throws(() => pickCommand(["--sent", "--outbox"]), { message: /one command per run/i });
});

test("misusing --sent or its modifiers prints the usage line (spec 018)", () => {
  const usage = { message: "Usage: pnpm start --sent [--success|--failed]" };
  for (const args of [
    ["--sent", "--success", "--failed"],
    ["--success"],
    ["--failed"],
    ["--outbox", "--failed"],
    ["--sent", "success"],
    ["--sent", "failed"],
  ]) {
    assert.throws(() => pickCommand(args), usage, args.join(" "));
  }
});

test("--direct-link is a command", () => {
  assert.equal(pickCommand(["--direct-link", "https://x", "--headed"]), "--direct-link");
  assert.throws(() => pickCommand(["--direct-link", "https://x", "--send"]), /one command per run/);
});
