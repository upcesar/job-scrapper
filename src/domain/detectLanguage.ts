import { LANGUAGE_WORDS } from "./languageWords.js";

export const LANGUAGES = ["en", "pt", "es"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Fewer common-word hits than this is too little evidence, so the post stays English. */
const MIN_HITS = 3;

/** The language with the most common-word hits; "en" unless the winner has ≥ 3 hits and beats the runner-up. */
export function detectLanguage(text: string): Language {
  const words = text.normalize("NFKC").toLowerCase().match(/\p{L}+/gu) ?? [];
  const scores = LANGUAGES.map((language) => {
    const known = new Set(LANGUAGE_WORDS[language]);
    return { language, hits: words.filter((word) => known.has(word)).length };
  }).sort((a, b) => b.hits - a.hits);

  const [first, second] = scores as [(typeof scores)[0], (typeof scores)[0]];
  return first.hits >= MIN_HITS && first.hits > second.hits ? first.language : "en";
}
