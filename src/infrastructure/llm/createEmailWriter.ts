import Anthropic from "@anthropic-ai/sdk";
import type { EmailWriter } from "../../application/EmailWriter.js";
import { AnthropicEmailWriter } from "./AnthropicEmailWriter.js";

const SUPPORTED = ["anthropic"] as const;

/** Picks the adapter named by LLM_PROVIDER. A new provider is one more case here (spec 009). */
export function createEmailWriter(config: { provider: string; model: string; apiKey: string }): EmailWriter {
  switch (config.provider.toLowerCase()) {
    case "anthropic":
      return new AnthropicEmailWriter(config.model, new Anthropic({ apiKey: config.apiKey }));
    default:
      throw new Error(`Unsupported LLM_PROVIDER "${config.provider}". Supported: ${SUPPORTED.join(", ")}.`);
  }
}
