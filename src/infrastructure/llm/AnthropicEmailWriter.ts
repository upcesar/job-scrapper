import Anthropic from "@anthropic-ai/sdk";
import type { EmailWriter, LlmPing, WrittenEmail } from "../../application/EmailWriter.js";
import type { EmailPrompt } from "../../domain/buildEmailPrompt.js";

/** Plenty for a 150-word e-mail in JSON; a reply that hits it is treated as cut off. */
const MAX_TOKENS = 4000;
/** A greeting needs a sentence at most; the cap keeps the check at a fraction of a cent. */
const PING_MAX_TOKENS = 64;

const EMAIL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: { subject: { type: "string" }, body: { type: "string" } },
};

/** EmailWriter backed by the Claude API (spec 009). The only file that knows about Anthropic. */
export class AnthropicEmailWriter implements EmailWriter {
  constructor(
    private readonly model: string,
    private readonly client: Anthropic,
  ) {}

  async write(prompt: EmailPrompt): Promise<WrittenEmail> {
    const response = await this.create({
      model: this.model,
      max_tokens: MAX_TOKENS,
      system: prompt.system,
      messages: [{ role: "user", content: userContent(prompt) }],
      output_config: { effort: "low", format: { type: "json_schema", schema: EMAIL_SCHEMA } },
    });

    if (response.stop_reason === "refusal") throw new Error("The AI declined to write this e-mail.");
    if (response.stop_reason === "max_tokens" || response.stop_reason === "model_context_window_exceeded") {
      throw new Error("The AI's reply was cut off.");
    }

    const text = response.content.find((block) => block.type === "text")?.text ?? "";
    const email = parseEmail(text);
    return {
      ...email,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }

  async ping(text: string): Promise<LlmPing> {
    const response = await this.create({
      model: this.model,
      max_tokens: PING_MAX_TOKENS,
      messages: [{ role: "user", content: text }],
    });
    return {
      reply: response.content.find((block) => block.type === "text")?.text.trim() ?? "",
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
  }

  private async create(request: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    try {
      return await this.client.messages.create(request);
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError) {
        throw new Error("The AI provider rejected LLM_API_KEY. Check it in .env.");
      }
      throw error;
    }
  }
}

/** The resume goes first as a PDF document, marked cacheable so later drafts in a run reuse it. Plain text when there is none. */
function userContent(prompt: EmailPrompt): string | Anthropic.ContentBlockParam[] {
  if (!prompt.resumePdf) return prompt.user;
  return [
    {
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: prompt.resumePdf },
      title: "Resume",
      cache_control: { type: "ephemeral" },
    },
    { type: "text", text: prompt.user },
  ];
}

function parseEmail(text: string): { subject: string; body: string } {
  try {
    const value = JSON.parse(text) as { subject?: unknown; body?: unknown };
    if (typeof value.subject === "string" && typeof value.body === "string") {
      return { subject: value.subject.trim(), body: value.body.trim() };
    }
  } catch {
    // Falls through to the error below.
  }
  throw new Error("The AI replied in an unexpected format.");
}
