import type { EmailPrompt } from "../domain/buildEmailPrompt.js";

export interface WrittenEmail {
  subject: string;
  body: string;
  inputTokens: number;
  outputTokens: number;
}

/** The reply to a ping: proof the key, the model and the network work. */
export interface LlmPing {
  reply: string;
  inputTokens: number;
  outputTokens: number;
}

/** Port: writes one e-mail from a provider-neutral prompt (spec 009). Throws a readable error on failure. */
export interface EmailWriter {
  write(prompt: EmailPrompt): Promise<WrittenEmail>;
  /** Sends one short message and returns the reply, as the cheapest check of the settings (--test-llm). */
  ping(text: string): Promise<LlmPing>;
}
