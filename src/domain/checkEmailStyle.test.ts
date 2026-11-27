import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEmailStyle } from "./checkEmailStyle.js";

const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
const ok = { subject: "Senior .NET role at Acme", body: `${words(79)} remotely` };
const ctx = { language: "en" as const, mayMentionLocation: false, city: "Lisbon", country: "Portugal" };
const withBody = (extra: string) => ({ ...ok, body: `${ok.body} ${extra}` });

test("a plain draft passes", () => {
  assert.deepEqual(checkEmailStyle(ok, ctx), []);
});

test("emojis are flagged", () => {
  assert.deepEqual(checkEmailStyle(withBody("launch 🚀"), ctx), ["Remove emojis."]);
});

test("the subject is checked for emojis too", () => {
  assert.deepEqual(checkEmailStyle({ ...ok, subject: "Hello 🚀" }, ctx), ["Remove emojis."]);
});

for (const mark of ["—", "–", "“quotes”", "…"]) {
  test(`fancy punctuation is flagged: ${mark}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(`a ${mark} b`), ctx), [
      "Use plain punctuation: no em or en dashes, curly quotes or the … character.",
    ]);
  });
}

for (const markdown of ["**bold**", "\n# Heading", "\n- item"]) {
  test(`Markdown is flagged: ${JSON.stringify(markdown)}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(markdown), ctx), ["Remove Markdown formatting."]);
  });
}

test("placeholders are flagged", () => {
  assert.deepEqual(checkEmailStyle(withBody("Hi [Name],"), ctx), ["Replace the placeholder [Name] with real text."]);
});

test("a body outside 60 to 150 words is flagged", () => {
  assert.deepEqual(checkEmailStyle({ ...ok, body: `${words(39)} remotely` }, ctx), ["The body has 40 words; keep it between 60 and 150."]);
  assert.deepEqual(checkEmailStyle({ ...ok, body: `${words(169)} remotely` }, ctx), ["The body has 170 words; keep it between 60 and 150."]);
});

test("a subject over 60 characters is flagged", () => {
  assert.deepEqual(checkEmailStyle({ ...ok, subject: "x".repeat(61) }, ctx), [
    "The subject has 61 characters; keep it to 60 at most.",
  ]);
});

for (const money of ["$80/hr", "€500 per day", "50k USD", "my rate", "R$ 100 por hora"]) {
  test(`pay is flagged: ${money}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(money), ctx), ["Do not mention pay or rates."]);
  });
}

test('"accurate" and "separate" are not "rate"', () => {
  assert.deepEqual(checkEmailStyle(withBody("accurate and separate"), ctx), []);
});

for (const visa of ["visa", "sponsorship", "work permit", "visto"]) {
  test(`visas are flagged: ${visa}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(visa), ctx), ["Do not mention visas, sponsorship or work permits."]);
  });
}

test("location is flagged only when not allowed", () => {
  const draft = withBody("based in Lisbon");
  assert.deepEqual(checkEmailStyle(draft, ctx), ["Do not mention the city or country."]);
  assert.deepEqual(checkEmailStyle(draft, { ...ctx, mayMentionLocation: true }), []);
});

test("stock phrases are flagged", () => {
  assert.deepEqual(checkEmailStyle(withBody("I hope this email finds you well."), ctx), [
    'Avoid the stock phrase "I hope this email finds you well".',
  ]);
});

for (const metric of ["scaled the API to 50k users", "2.5k requests per second", "built rate limiting", "cut the error rate by 30%"]) {
  test(`engineering metrics are not pay: ${metric}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(metric), ctx), []);
  });
}

for (const money of ["$50k", "my hourly rate", "day rate", "rate: 500"]) {
  test(`pay is still flagged: ${money}`, () => {
    assert.deepEqual(checkEmailStyle(withBody(money), ctx), ["Do not mention pay or rates."]);
  });
}

test("a body without a remote-work word is flagged, by language", () => {
  assert.deepEqual(checkEmailStyle({ ...ok, body: words(80) }, ctx), ["Say that you have been working 100% remotely with a client."]);
  assert.deepEqual(checkEmailStyle({ ...ok, body: `${words(80)} teletrabajo` }, { ...ctx, language: "es" }), []);
});
