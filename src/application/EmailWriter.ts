import type { EmailPrompt } from "../domain/buildEmailPrompt.js";

/** One reply: the AI's verdict on the work mode and its reading of the post come before the e-mail (spec 017). */
export interface WrittenEmail {
  fullyRemote: boolean;
  /** When not fully remote, the words of the post that show it; may be empty. */
  blockingPhrase: string;
  /** The post's key needs. */
  needs: string[];
  /** The resume facts that answer them. */
  matches: string[];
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
