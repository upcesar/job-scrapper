import { test } from "node:test";
import assert from "node:assert/strict";
import { backoffDelayMs, capsAllow, messageIdFor, randomDelayMs } from "./sending.js";

test("backoffDelayMs waits 5 minutes, then 30, then gives up", () => {
  assert.deepEqual([1, 2, 3, 4].map(backoffDelayMs), [300_000, 1_800_000, null, null]);
});

test("capsAllow reports which cap stops the run", () => {
  const caps = { hourly: 10, daily: 15 };
  assert.equal(capsAllow({ lastHour: 9, lastDay: 14 }, caps), "ok");
  assert.equal(capsAllow({ lastHour: 10, lastDay: 3 }, caps), "hourly-cap");
  assert.equal(capsAllow({ lastHour: 2, lastDay: 15 }, caps), "daily-cap");
  assert.equal(capsAllow({ lastHour: 10, lastDay: 15 }, caps), "daily-cap");
});

test("randomDelayMs picks whole seconds in the range", () => {
  assert.equal(randomDelayMs(30, 90, () => 0), 30_000);
  assert.equal(randomDelayMs(30, 90, () => 0.5), 60_000);
  assert.equal(randomDelayMs(30, 90, () => 0.9999), 90_000);
});

test("messageIdFor uses the sender's domain, lower-cased", () => {
  assert.equal(messageIdFor("abc", "Me@Mail.Example.com"), "<abc@mail.example.com>");
});
