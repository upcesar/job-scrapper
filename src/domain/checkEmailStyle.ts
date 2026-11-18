import { STOCK_PHRASES, VISA_WORDS } from "./emailStyleRules.js";

export interface StyleContext {
  /** True when the post cares about time zones, so naming the city and country is allowed. */
  mayMentionLocation: boolean;
  city: string;
  country: string;
}

const MIN_WORDS = 60;
const MAX_WORDS = 150;
const MAX_SUBJECT = 60;

const EMOJI = /\p{Extended_Pictographic}/u;
const FANCY_PUNCTUATION = /[\u2014\u2013\u201C\u201D\u2018\u2019\u2026]/;
const MARKDOWN = /\*\*|__|`|^\s*#{1,6}\s|^\s*[-*+]\s|\[[^\]\n]+\]\([^)\n]+\)/m;
const PLACEHOLDER = /\[[^\]\n]+\]/;
const MONEY =
  /(?:[$€£]|\b(?:usd|eur|gbp|brl)\b|r\$)\s?\d|\d[\d.,]*\s?(?:k\b|usd|eur|gbp)|\/\s?h(?:r|our)?\b|\bper hour\b|\bpor hora\b|\brates?\b/i;

/** A case-insensitive whole-word pattern for any of the phrases. */
function wholeWords(phrases: readonly string[]): RegExp {
  const escaped = phrases.map((phrase) => phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

const VISA = wholeWords(VISA_WORDS);
const STOCK = STOCK_PHRASES.map((phrase) => ({ phrase, pattern: wholeWords([phrase]) }));

/** Problems in a draft (before the signature is added); empty when it passes. */
export function checkEmailStyle(draft: { subject: string; body: string }, context: StyleContext): string[] {
  const text = `${draft.subject}\n${draft.body}`;
  const problems: string[] = [];

  if (EMOJI.test(text)) problems.push("Remove emojis.");
  if (FANCY_PUNCTUATION.test(text)) problems.push("Use plain punctuation: no em or en dashes, curly quotes or the … character.");
  if (MARKDOWN.test(draft.body)) problems.push("Remove Markdown formatting.");
  const placeholder = text.match(PLACEHOLDER);
  if (placeholder) problems.push(`Replace the placeholder ${placeholder[0]} with real text.`);

  const wordCount = draft.body.split(/\s+/).filter(Boolean).length;
  if (wordCount < MIN_WORDS || wordCount > MAX_WORDS) {
    problems.push(`The body has ${wordCount} words; keep it between ${MIN_WORDS} and ${MAX_WORDS}.`);
  }
  if (draft.subject.length > MAX_SUBJECT) {
    problems.push(`The subject has ${draft.subject.length} characters; keep it to ${MAX_SUBJECT} at most.`);
  }

  if (MONEY.test(text)) problems.push("Do not mention pay or rates.");
  if (VISA.test(text)) problems.push("Do not mention visas, sponsorship or work permits.");
  const places = [context.city, context.country].filter((place) => place.trim() !== "");
  if (!context.mayMentionLocation && places.length > 0 && wholeWords(places).test(text)) {
    problems.push("Do not mention the city or country.");
  }
  for (const { phrase, pattern } of STOCK) {
    if (pattern.test(text)) problems.push(`Avoid the stock phrase "${phrase}".`);
  }

  return problems;
}
