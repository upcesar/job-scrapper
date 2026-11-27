import { test } from "node:test";
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { AnthropicEmailWriter } from "./AnthropicEmailWriter.js";

const prompt = { system: "Write plainly.", user: "Post: hiring" };
const reply = { fullyRemote: true, blockingPhrase: "", needs: ["n"], matches: ["m"], subject: "S", body: "B" };

/** A client whose messages.create records the request and answers with `reply` (or throws it). */
function stubClient(reply: unknown) {
  const requests: Record<string, any>[] = [];
  const client = {
    messages: {
      async create(request: Record<string, any>) {
        requests.push(request);
        if (reply instanceof Error) throw reply;
        return reply;
      },
    },
  } as unknown as Anthropic;
  return { client, requests };
}

const response = (text: string, stop_reason = "end_turn") => ({
  stop_reason,
  content: [{ type: "text", text }],
  usage: { input_tokens: 1200, output_tokens: 300 },
});

test("sends the prompt with JSON output and medium effort", async () => {
  const { client, requests } = stubClient(response(JSON.stringify(reply)));

  await new AnthropicEmailWriter("m", client).write(prompt);

  const [request] = requests;
  assert.equal(request?.model, "m");
  assert.equal(request?.system, prompt.system);
  assert.deepEqual(request?.messages, [{ role: "user", content: prompt.user }]);
  assert.equal(request?.output_config.effort, "medium");
  assert.equal(request?.max_tokens, 8000);
  assert.equal(request?.output_config.format.type, "json_schema");
  assert.deepEqual(request?.output_config.format.schema.required, Object.keys(reply));
});

test("returns the verdict, the reading, the e-mail and token counts", async () => {
  const { client } = stubClient(response(JSON.stringify(reply)));

  assert.deepEqual(await new AnthropicEmailWriter("m", client).write(prompt), {
    ...reply,
    inputTokens: 1200,
    outputTokens: 300,
  });
});

test("a refusal is explained", async () => {
  const { client } = stubClient(response("", "refusal"));
  await assert.rejects(new AnthropicEmailWriter("m", client).write(prompt), {
    message: "The AI declined to write this e-mail.",
  });
});

test("a cut-off reply is explained", async () => {
  const { client } = stubClient(response('{"subject":"S","bo', "max_tokens"));
  await assert.rejects(new AnthropicEmailWriter("m", client).write(prompt), { message: "The AI's reply was cut off." });
});

const without = (field: string) => JSON.stringify({ ...reply, [field]: undefined });
const broken = (fields: object) => JSON.stringify({ ...reply, ...fields });

for (const text of ["not json", "null", broken({ subject: 1 }), without("body"), without("fullyRemote"), broken({ fullyRemote: "yes" }), broken({ needs: "n" }), broken({ matches: [1] })]) {
  test(`an unexpected reply is explained: ${text}`, async () => {
    const { client } = stubClient(response(text));
    await assert.rejects(new AnthropicEmailWriter("m", client).write(prompt), {
      message: "The AI replied in an unexpected format.",
    });
  });
}

test("explains a rejected key", async () => {
  const { client } = stubClient(new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key", new Headers()));
  await assert.rejects(new AnthropicEmailWriter("m", client).write(prompt), {
    message: "The AI provider rejected LLM_API_KEY. Check it in .env.",
  });
});

test("other errors pass through", async () => {
  const { client } = stubClient(new Error("network down"));
  await assert.rejects(new AnthropicEmailWriter("m", client).write(prompt), { message: "network down" });
});

test("ping sends one short message and returns the reply with token counts", async () => {
  const { client, requests } = stubClient(response("Hello there!"));

  const result = await new AnthropicEmailWriter("m", client).ping("Hi");

  assert.deepEqual(result, { reply: "Hello there!", inputTokens: 1200, outputTokens: 300 });
  const [request] = requests;
  assert.equal(request?.model, "m");
  assert.equal(request?.max_tokens, 64);
  assert.deepEqual(request?.messages, [{ role: "user", content: "Hi" }]);
  assert.equal(request?.output_config, undefined);
  assert.equal(request?.thinking, undefined);
});

test("ping explains a rejected key", async () => {
  const { client } = stubClient(new Anthropic.AuthenticationError(401, undefined, "invalid x-api-key", new Headers()));
  await assert.rejects(new AnthropicEmailWriter("m", client).ping("Hi"), {
    message: "The AI provider rejected LLM_API_KEY. Check it in .env.",
  });
});

test("the resume goes first as a cacheable PDF document, then the user text", async () => {
  const { client, requests } = stubClient(response(JSON.stringify(reply)));

  await new AnthropicEmailWriter("m", client).write({ ...prompt, resumePdf: "JVBERg==" });

  const content = requests[0]?.messages[0].content;
  assert.deepEqual(content[0], {
    type: "document",
    source: { type: "base64", media_type: "application/pdf", data: "JVBERg==" },
    title: "Resume",
    cache_control: { type: "ephemeral" },
  });
  assert.deepEqual(content[1], { type: "text", text: prompt.user });
});
