import { createHash } from "node:crypto";
import type { EmailPrompt } from "./buildEmailPrompt.js";

/**
 * What a draft was written from: the instructions, the message about the post, the resume and the signature. While it
 * stays the same, writing the draft again would only spend tokens (spec 017).
 */
export function draftFingerprint(prompt: EmailPrompt, signature: string): string {
  const inputs = JSON.stringify([prompt.system, prompt.user, prompt.resumePdf ?? "", signature]);
  return createHash("sha256").update(inputs).digest("hex");
}
