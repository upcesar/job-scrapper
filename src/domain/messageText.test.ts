import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMessage, parseMessage } from "./messageText.js";

test("parses Subject and body", () => {
  assert.deepEqual(parseMessage("Subject: S\n\nHello\nthere\n"), { subject: "S", body: "Hello\nthere" });
});

test("parses To and Subject in any case, with CRLF", () => {
  assert.deepEqual(parseMessage("to: a@b.io\r\nSUBJECT: S\r\n\r\nB"), { to: "a@b.io", subject: "S", body: "B" });
});

test("a missing subject throws", () => {
  assert.throws(() => parseMessage("To: a@b.io\n\nBody"), { message: 'A message needs a "Subject:" line at the top.' });
  assert.throws(() => parseMessage("Hello there"), { message: 'A message needs a "Subject:" line at the top.' });
});

test("an unknown header throws", () => {
  assert.throws(() => parseMessage("Subject: S\nCc: x@y.io\n\nBody"), { message: 'Unknown header "Cc". Use To: and Subject:.' });
});

test("an empty body throws", () => {
  assert.throws(() => parseMessage("Subject: S\n\n   \n"), { message: "The message body is empty." });
});

test("format and parse round-trip", () => {
  const message = { to: "a@b.io", subject: "S", body: "Line 1\n\nLine 2" };
  assert.deepEqual(parseMessage(formatMessage(message)), message);
});

test("a byte order mark from the editor is ignored", () => {
  assert.deepEqual(parseMessage("﻿To: a@b.io\nSubject: S\n\nB"), { to: "a@b.io", subject: "S", body: "B" });
});
