import type { EmailPrompt } from "../domain/buildEmailPrompt.js";

export interface WrittenEmail {
  subject: string;
  body: string;
  inputTokens: number;
  outputTokens: number;
}

/** Port: writes one e-mail from a provider-neutral prompt (spec 009). Throws a readable error on failure. */
export interface EmailWriter {
  write(prompt: EmailPrompt): Promise<WrittenEmail>;
}
