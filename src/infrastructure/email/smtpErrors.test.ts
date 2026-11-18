import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySmtpError } from "./smtpErrors.js";

test("a rejected login is an auth failure", () => {
  assert.equal(classifySmtpError("EAUTH", 535), "auth");
  assert.equal(classifySmtpError(undefined, 535), "auth");
});

test("a 5xx reply is permanent", () => {
  assert.equal(classifySmtpError("EENVELOPE", 550), "permanent");
});

test("4xx replies and network errors are temporary", () => {
  assert.equal(classifySmtpError(undefined, 421), "temporary");
  assert.equal(classifySmtpError("ECONNECTION", undefined), "temporary");
  assert.equal(classifySmtpError("ETIMEDOUT", undefined), "temporary");
});
