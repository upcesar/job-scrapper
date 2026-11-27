import type { Language } from "./detectLanguage.js";

/** Words that say work is remote, matched as whole words in normalized text (spec 017). */
export const REMOTE_WORDS: Record<Language, readonly string[]> = {
  en: ["remote", "remotely", "work from home", "wfh", "home office", "home-office"],
  pt: ["remoto", "remota", "remotos", "remotas", "remotamente", "home office", "home-office", "teletrabalho"],
  es: ["remoto", "remota", "remotos", "remotas", "remotamente", "teletrabajo"],
};

/** A remote interview says nothing about where the work is done, so these are removed before looking for remote words. */
export const REMOTE_INTERVIEW: readonly RegExp[] = [
  /\bremote interviews?\b/g,
  /\binterview(?:s| mode| type| process)?[^\S\n]*:[^\S\n]*remote\b/g,
  /\bentrevista remota\b/g,
];

/** Statements that offer remote work: a learned phrase that is part of one is never activated. */
export const PROTECTED_PHRASES: readonly string[] = ["100% remote", "fully remote", "work from home", "location: remote", "remote or hybrid"];

/** A learned phrase must be specific enough not to block good posts, and short enough to recur. */
export const LEARNED_PHRASE_LIMITS = { minWords: 2, maxWords: 8, maxLength: 60 };
