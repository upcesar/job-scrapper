import { test } from "node:test";
import assert from "node:assert/strict";
import { ConsoleLogger, parseLogLevel, type LogLevel } from "./ConsoleLogger.js";

function capture(minLevel: LogLevel = "info") {
  const lines: string[] = [];
  const logger = new ConsoleLogger("linkedin", minLevel, (line) => lines.push(line), () => new Date("2026-11-17T10:02:03.123Z"));
  return { logger, lines };
}

test("formats time, level, scope, message and fields", () => {
  const { logger, lines } = capture();

  logger.info("Scrolled", { scroll: 2, boxes: 9, done: false });

  assert.deepEqual(lines, ["2026-11-17T10:02:03.123Z INFO  [linkedin] Scrolled scroll=2 boxes=9 done=false"]);
});

test("quotes values with spaces or quotes, and skips undefined", () => {
  const { logger, lines } = capture();

  logger.warn("Saved", { author: "Ryan Partlan", id: "abc", quote: 'say "hi"', missing: undefined, url: null });

  assert.equal(lines[0], '2026-11-17T10:02:03.123Z WARN  [linkedin] Saved author="Ryan Partlan" id=abc quote="say \\"hi\\"" url=null');
});

test("drops messages below the minimum level", () => {
  const { logger, lines } = capture("warn");

  logger.debug("d");
  logger.info("i");
  logger.warn("w");
  logger.error("e");

  assert.deepEqual(lines.map((line) => line.split(" ")[1]), ["WARN", "ERROR"]);
});

test("parses the log level, falling back to info", () => {
  assert.equal(parseLogLevel("debug"), "debug");
  assert.equal(parseLogLevel(" ERROR "), "error");
  assert.equal(parseLogLevel("verbose"), "info");
  assert.equal(parseLogLevel(undefined), "info");
});
