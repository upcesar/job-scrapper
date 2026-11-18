import { test } from "node:test";
import assert from "node:assert/strict";
import { AnthropicEmailWriter } from "./AnthropicEmailWriter.js";
import { createEmailWriter } from "./createEmailWriter.js";

test("anthropic gives an AnthropicEmailWriter", () => {
  assert.ok(createEmailWriter({ provider: "anthropic", model: "m", apiKey: "k" }) instanceof AnthropicEmailWriter);
});

test("an unknown provider is refused", () => {
  assert.throws(() => createEmailWriter({ provider: "openai", model: "m", apiKey: "k" }), {
    message: 'Unsupported LLM_PROVIDER "openai". Supported: anthropic.',
  });
});
