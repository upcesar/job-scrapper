import { test } from "node:test";
import assert from "node:assert/strict";
import { extractEmails } from "./extractEmails.js";

test("finds an address", () => {
  assert.deepEqual(extractEmails("Send your CV to jobs@acme.io today"), ["jobs@acme.io"]);
});

test("strips trailing punctuation", () => {
  assert.deepEqual(extractEmails("Email jobs@acme.io."), ["jobs@acme.io"]);
  assert.deepEqual(extractEmails("(jobs@acme.io)"), ["jobs@acme.io"]);
});

test("normalises styled unicode and case", () => {
  assert.deepEqual(extractEmails("𝐉𝐨𝐛𝐬@𝐀𝐜𝐦𝐞.𝐢𝐨"), ["jobs@acme.io"]);
  assert.deepEqual(extractEmails("Jobs@Acme.IO"), ["jobs@acme.io"]);
});

test("keeps order and removes duplicates", () => {
  assert.deepEqual(extractEmails("a@x.com, b@y.org, A@x.com"), ["a@x.com", "b@y.org"]);
});

test("skips no-reply addresses", () => {
  assert.deepEqual(extractEmails("noreply@acme.io no-reply@acme.io hr@acme.io"), ["hr@acme.io"]);
});

test("skips image file names", () => {
  assert.deepEqual(extractEmails("logo@2x.png banner@3x.jpg hr@acme.io"), ["hr@acme.io"]);
});

test("returns nothing without an address", () => {
  assert.deepEqual(extractEmails("Remote .NET contract, DM me"), []);
});
