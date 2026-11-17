/** Share of the shorter post's phrases that must also appear in the other post. */
const MIN_OVERLAP = 0.8;
/** Words per phrase. */
const PHRASE_LENGTH = 3;
/** Shorter texts overlap by chance; exact copies are still caught by the content hash. */
const MIN_PHRASES = 20;

/** True when one post is a reworded copy or reshare of the other (spec 005). */
export function isNearDuplicate(a: string, b: string): boolean {
  const phrasesA = phrases(a);
  const phrasesB = phrases(b);
  const [smaller, larger] = phrasesA.size <= phrasesB.size ? [phrasesA, phrasesB] : [phrasesB, phrasesA];
  if (smaller.size < MIN_PHRASES) return false;

  let shared = 0;
  for (const phrase of smaller) if (larger.has(phrase)) shared++;
  return shared / smaller.size >= MIN_OVERLAP;
}

function phrases(text: string): Set<string> {
  const words = text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const result = new Set<string>();
  for (let i = 0; i + PHRASE_LENGTH <= words.length; i++) result.add(words.slice(i, i + PHRASE_LENGTH).join(" "));
  return result;
}
