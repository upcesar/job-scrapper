import Anthropic from "@anthropic-ai/sdk";
import type { EmailWriter, LlmPing, WrittenEmail } from "../../application/EmailWriter.js";
import type { EmailPrompt } from "../../domain/buildEmailPrompt.js";

/** Room for the model's thinking, its reading of the post and a 150-word e-mail; a reply that hits it is treated as cut off. */
const MAX_TOKENS = 8000;
/** A greeting needs a sentence at most; the cap keeps the check at a fraction of a cent. */
const PING_MAX_TOKENS = 64;

const TEXT_LIST = { type: "array", items: { type: "string" } };

/** The order matters: the model writes the verdict and its reading of the post before the e-mail (spec 017). */
const EMAIL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["fullyRemote", "blockingPhrase", "needs", "matches", "subject", "body"],
  properties: {
    fullyRemote: { type: "boolean" },
    blockingPhrase: { type: "string" },
    needs: TEXT_LIST,
    matches: TEXT_LIST,
    subject: { type: "string" },
    body: { type: "string" },
  },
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
      // Medium: each post has to be read closely, for its work mode and its needs (spec 017).
      output_config: { effort: "medium", format: { type: "json_schema", schema: EMAIL_SCHEMA } },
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

type Reply = Omit<WrittenEmail, "inputTokens" | "outputTokens">;

const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

function parseEmail(text: string): Reply {
  try {
    const { fullyRemote, blockingPhrase, needs, matches, subject, body } = JSON.parse(text) as Record<string, unknown>;
    if (
      typeof fullyRemote === "boolean" &&
      typeof blockingPhrase === "string" &&
      isTextList(needs) &&
      isTextList(matches) &&
      typeof subject === "string" &&
      typeof body === "string"
    ) {
      return { fullyRemote, blockingPhrase: blockingPhrase.trim(), needs, matches, subject: subject.trim(), body: body.trim() };
    }
  } catch {
    // Not JSON, or not an object: falls through to the error below.
  }
  throw new Error("The AI replied in an unexpected format.");
}
