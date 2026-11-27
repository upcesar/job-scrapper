import type { Language } from "./detectLanguage.js";

/** Words that say work is remote, matched as whole words in normalized text (spec 017). */
export const REMOTE_WORDS: Record<Language, readonly string[]> = {
  en: ["remote", "remotely", "work from home", "work from anywhere", "wfh", "home office", "home-office", "homeoffice", "telework", "teleworking"],
  pt: ["remoto", "remota", "remotos", "remotas", "remotamente", "home office", "home-office", "homeoffice", "teletrabalho"],
  es: ["remoto", "remota", "remotos", "remotas", "remotamente", "teletrabajo", "desde casa"],
};

export const HYBRID_WORDS: readonly string[] = ["hybrid", "híbrido", "hibrido", "híbrida", "hibrida"];

/** What turns a phrase about remote or hybrid work into a refusal of it: a negation, "occasional", or under 100%. */
export const RULES_REMOTE_OUT: readonly RegExp[] = [
  /(?<![\p{L}\p{N}])(?:not|no|non|não|nao|sem|sin|occasional|occasionally|initially)(?![\p{L}\p{N}])/u,
  /(?<!\p{N})[1-9]?\d ?%/u,
];

/** A learned phrase that opens like this is a place, and places are often followed by "/ remote". */
export const LOCATION_PHRASE = /^(?:work )?location(?![\p{L}\p{N}])/u;

/** A remote interview says nothing about where the work is done, so these are removed before looking for remote words. */
export const REMOTE_INTERVIEW: readonly RegExp[] = [
  /\bremote interviews?\b/g,
  /\binterview(?:s| mode| type| process)?[^\S\n]*:[^\S\n]*remote\b/g,
  /\bentrevista remota\b/g,
];

/** Statements that offer remote work: a learned phrase that is part of one is never activated. */
export const PROTECTED_PHRASES: readonly string[] = [
  "100% remote",
  "fully remote",
  "work from home",
  "work from anywhere",
  "location: remote",
  "remote or hybrid",
];

/** A learned phrase must be specific enough not to block good posts, and short enough to recur. */
export const LEARNED_PHRASE_LIMITS = { minWords: 2, maxWords: 8, maxLength: 60 };
