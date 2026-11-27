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
