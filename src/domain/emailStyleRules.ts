import type { Language } from "./detectLanguage.js";

/**
 * Phrases that make an e-mail read as written by a template or an AI (spec 009).
 * Matched as whole words, any case; the problem message quotes them as written here.
 */
export const STOCK_PHRASES: readonly string[] = [
  "I hope this email finds you well",
  "I hope this message finds you well",
  "I hope you are doing well",
  "I came across your post",
  "I am writing to express",
  "I would love the opportunity",
  "I am excited to",
  "thrilled",
  "passionate about",
  "leverage my",
  "look no further",
  "delve",
  "game-changer",
];

/** Words about immigration status, in English, Portuguese and Spanish. */
export const VISA_WORDS: readonly string[] = [
  "visa",
  "visas",
  "sponsor",
  "sponsorship",
  "work permit",
  "visto",
  "vistos",
  "patrocínio",
  "autorização de trabalho",
  "permiso de trabajo",
];

/** Words that say the remote work went well; one belongs in the sentence about it (spec 017). */
export const SUCCESS_WORDS: Record<Language, readonly string[]> = {
  en: ["successfully", "successful", "success"],
  pt: ["sucesso", "êxito", "bem-sucedido", "bem-sucedida"],
  es: ["éxito", "exitosamente", "exitoso", "exitosa", "satisfactoriamente"],
};
