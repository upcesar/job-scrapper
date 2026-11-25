import { test } from "node:test";
import assert from "node:assert/strict";
import { previewWords } from "./previewWords.js";

test("takes the first words and adds ... only when words were left out", () => {
  assert.equal(previewWords("We are hiring a senior .NET developer", 5), "We are hiring a senior...");
  assert.equal(previewWords("We are hiring a senior", 5), "We are hiring a senior");
  assert.equal(previewWords("Hiring now", 5), "Hiring now");
});

test("collapses whitespace and newlines to single spaces", () => {
  assert.equal(previewWords("  Hiring:\n\n .NET   developer for our team ", 5), "Hiring: .NET developer for our...");
});

test("can always end with ... for a cut preview", () => {
  assert.equal(previewWords("Hiring now", 4, true), "Hiring now...");
});

test("an empty text gives an empty string", () => {
  assert.equal(previewWords("   ", 5), "");
});
