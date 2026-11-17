import { test } from "node:test";
import assert from "node:assert/strict";
import { SearchQuery } from "./SearchQuery.js";

test("trims surrounding whitespace", () => {
  assert.equal(SearchQuery.create("  .NET contracts \n").keywords, ".NET contracts");
});

test("rejects an empty string", () => {
  assert.throws(() => SearchQuery.create(""), /must not be empty/);
});

test("rejects whitespace-only input", () => {
  assert.throws(() => SearchQuery.create(" \t\n"), /must not be empty/);
});
