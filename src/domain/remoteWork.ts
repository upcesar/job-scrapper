import type { Language } from "./detectLanguage.js";
import { REMOTE_INTERVIEW, REMOTE_WORDS } from "./remoteRules.js";

export type RemoteEligibility = { remote: true } | { remote: false; reason: string };

/** A "#" that follows a letter or digit, as in "C#", does not start a hashtag. */
const HASHTAG = /(?<![\p{L}\p{N}])#[\p{L}\p{N}_]+/gu;

/** NFKC, lower case, every dash as "-", ’ as ', runs of spaces and tabs as one space (line breaks kept), trimmed. */
export function normalizePhrase(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[^\S\n]+/g, " ")
    .trim();
}

const postText = (body: string) => normalizePhrase(body).replace(HASHTAG, " ");

/** Literal match with no letter or digit on either side. */
function containsWords(text: string, phrase: string): boolean {
  if (phrase === "") return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
}

/** Whole-word, literal match of `phrase` in the normalized post with hashtags removed. An empty phrase matches nothing. */
export function postContainsPhrase(body: string, phrase: string): boolean {
  return containsWords(postText(body), normalizePhrase(phrase));
}

const ALL_REMOTE_WORDS = [...new Set(Object.values(REMOTE_WORDS).flat())];

/** Whether a post offers remote work: it says so, and holds none of the blocking phrases (spec 017). */
export function remoteEligibility(body: string, activePhrases: readonly string[]): RemoteEligibility {
  const text = postText(body);
  const withoutInterview = REMOTE_INTERVIEW.reduce((rest, pattern) => rest.replace(pattern, " "), text);
  if (!ALL_REMOTE_WORDS.some((word) => containsWords(withoutInterview, word))) {
    return { remote: false, reason: "no remote mention" };
  }
  const blocking = activePhrases.find((phrase) => containsWords(withoutInterview, normalizePhrase(phrase)));
  return blocking === undefined ? { remote: true } : { remote: false, reason: `blocked by "${blocking}"` };
}

/** Whether text uses a remote-work word of that language. */
export function mentionsRemoteWork(text: string, language: Language): boolean {
  const normalized = normalizePhrase(text);
  return REMOTE_WORDS[language].some((word) => containsWords(normalized, word));
}
