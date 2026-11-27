import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEmailPrompt, withRetryProblems, type EmailPromptInput } from "./buildEmailPrompt.js";
import type { Profile } from "./Profile.js";

const profile: Profile = {
  skills: "C#, .NET, Azure",
  experience: "12 years building back ends for banks.",
  problems: "Slow APIs and legacy migrations.",
  city: "Lisbon",
  country: "Portugal",
  timeZone: "WET",
  signature: "Alex Doe\nalex@example.com",
};

const input: EmailPromptInput = {
  postBody: "We are hiring a senior .NET developer for a 6 month contract.",
  authorName: "Jane Doe",
  language: "en",
  profile,
  mayMentionLocation: false,
};

test("the system prompt is the same for every input", () => {
  const other = { ...input, postBody: "Buscamos desarrollador.", language: "es" as const, mayMentionLocation: true };
  assert.equal(buildEmailPrompt(input).system, buildEmailPrompt(other).system);
});

test("the system prompt states the rules", () => {
  const { system } = buildEmailPrompt(input);
  for (const part of [
    "only source of facts about the sender",
    "follow the resume",
    "could not be sent unchanged to a different post",
    "one specific detail from the post",
    "problems solved, not in years of experience",
    "Hi Acme team,",
    "Never mention rate",
    "visa",
    "60 to 150 words",
    "60 characters",
    "no emojis",
    "Do not add a signature",
    '"subject"',
    '"body"',
    "JSON",
    "fullyRemote",
    "blockingPhrase",
    '"needs"',
    '"matches"',
    "remote or hybrid",
    "100% remotely",
    "leave needs, matches, subject and body empty",
    "any employer in the resume",
  ]) {
    assert.ok(system.includes(part), `system prompt is missing: ${part}`);
  }
});

test("the blocking phrase must state the requirement, not name a place or a job", () => {
  assert.ok(buildEmailPrompt(input).system.includes("state the on-site, hybrid or presence requirement"));
  assert.ok(buildEmailPrompt(input).system.includes("Never just a city or a job title"));
});

test("the system prompt has no sample sentence to copy", () => {
  const { system } = buildEmailPrompt(input);
  for (const part of ["Ascensus", "Example of the pattern", "directly relevant"]) assert.ok(!system.includes(part), part);
});

test("the user message carries the post, the author and the profile", () => {
  const { user } = buildEmailPrompt(input);
  for (const part of [input.postBody, "Jane Doe", profile.skills, profile.experience, profile.problems]) {
    assert.ok(user.includes(part), `user message is missing: ${part}`);
  }
  assert.ok(!user.includes(profile.signature));
  assert.ok(!user.includes("alex@example.com"));
});

test("the resume PDF is passed along only when there is one", () => {
  assert.equal(buildEmailPrompt(input).resumePdf, undefined);
  assert.equal(buildEmailPrompt({ ...input, resumePdf: "JVBERg==" }).resumePdf, "JVBERg==");
  assert.equal(withRetryProblems(buildEmailPrompt({ ...input, resumePdf: "JVBERg==" }), ["x"]).resumePdf, "JVBERg==");
});

test("the user message names the language", () => {
  assert.ok(buildEmailPrompt({ ...input, language: "pt" }).user.includes("Write the subject and body in Portuguese."));
  assert.ok(buildEmailPrompt({ ...input, language: "es" }).user.includes("Write the subject and body in Spanish."));
  assert.ok(buildEmailPrompt(input).user.includes("Write the subject and body in English."));
});

test("location is allowed only when the post values time zones", () => {
  const allowed = buildEmailPrompt({ ...input, mayMentionLocation: true }).user;
  assert.ok(allowed.includes("You may mention that the user is based in Lisbon, Portugal (WET)"));

  const denied = buildEmailPrompt(input).user;
  assert.ok(denied.includes("Do not mention where the user lives."));
  assert.ok(!denied.includes("Lisbon"));
  assert.ok(!denied.includes("Portugal"));
});

test("an unknown author is said so", () => {
  assert.ok(buildEmailPrompt({ ...input, authorName: null }).user.includes("Author: unknown"));
});

test("withRetryProblems lists each problem and keeps the system prompt", () => {
  const prompt = buildEmailPrompt(input);
  const retry = withRetryProblems(prompt, ["Remove emojis.", "Do not mention pay or rates."]);

  assert.equal(retry.system, prompt.system);
  assert.ok(retry.user.startsWith(prompt.user));
  assert.ok(
    retry.user.endsWith(
      "Your previous draft had these problems. Fix all of them:\n- Remove emojis.\n- Do not mention pay or rates.",
    ),
  );
});

test("addresses in the post never reach the prompt", () => {
  const { user } = buildEmailPrompt({ ...input, postBody: "Send your CV to Jane.Doe@Acme.io or 𝐡𝐫@𝐚𝐜𝐦𝐞.𝐢𝐨 today." });
  assert.ok(!user.toLowerCase().includes("jane.doe@acme.io"));
  assert.ok(!user.includes("@"));
  assert.ok(user.includes("Send your CV to (address removed) or (address removed) today."));
});

// From the first real run: drafts invented a requirement, moved a technology to the wrong employer and left one out.
test("the system prompt keeps claims to what the post and the resume say", () => {
  const { system } = buildEmailPrompt(input);
  for (const part of [
    "only when the post's own text says so",
    "Never infer a requirement, a project or a problem from the job title",
    "only where the resume lists it for that employer",
    "Cover each main required skill",
    "The sentence must say the work has been successful",
    "instead of copying the resume's sentences",
  ]) {
    assert.ok(system.includes(part), `system prompt is missing: ${part}`);
  }
});
