import { removeEmails } from "./extractEmails.js";
import { LEARNED_PHRASE_LIMITS, PROTECTED_PHRASES } from "./remoteRules.js";
import { normalizePhrase, postContainsPhrase } from "./remoteWork.js";

export interface JudgedPhrase {
  phrase: string;
  active: boolean;
  /** Why it was left off; null when active. */
  note: string | null;
}

/** Quotes around the phrase and punctuation after it, which the AI may add. */
const WRAPPING = /^[\s"'`“”«»]+|[\s"'`“”«».,;:!]+$/g;

/**
 * Whether a blocking phrase the AI suggested may take effect (spec 017). `acceptedBodies` are the texts of the posts
 * the AI has judged remote: a phrase one of them uses would block good posts.
 */
export function judgeLearnedPhrase(raw: string, postBody: string, acceptedBodies: readonly string[]): JudgedPhrase {
  const phrase = normalizePhrase(raw).replace(WRAPPING, "");
  const note = problem(phrase, postBody, acceptedBodies);
  return { phrase, active: note === null, note };
}

function problem(phrase: string, postBody: string, acceptedBodies: readonly string[]): string | null {
  const { minWords, maxWords, maxLength } = LEARNED_PHRASE_LIMITS;
  if (phrase === "") return "no phrase given";
  if (removeEmails(phrase) !== phrase) return "holds an e-mail address";
  const words = phrase.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
  if (words < minWords || words > maxWords || phrase.length > maxLength) {
    return `needs ${minWords} to ${maxWords} words and at most ${maxLength} characters`;
  }
  if (!postContainsPhrase(postBody, phrase)) return "not in the post";
  if (PROTECTED_PHRASES.some((statement) => postContainsPhrase(statement, phrase))) return "part of a remote statement";
  if (acceptedBodies.some((body) => postContainsPhrase(body, phrase))) return "found in a post judged remote";
  return null;
}
