import type { Language } from "./detectLanguage.js";

/**
 * Common words that tell the languages apart (spec 009). Words Portuguese and Spanish
 * share ("de", "que", "para", "está") are left out so they never tip the balance.
 */
export const LANGUAGE_WORDS: Record<Language, readonly string[]> = {
  en: [
    "the", "and", "you", "we", "are", "with", "will", "our", "team", "is", "this", "have", "looking",
    "experience", "work", "hiring", "role", "years", "join", "be", "an", "your", "us", "that", "it",
  ],
  pt: [
    "você", "nossa", "nosso", "vaga", "vagas", "não", "trabalhar", "equipe", "experiência", "estamos",
    "contratando", "desenvolvedor", "com", "uma", "um", "são", "também", "em", "na", "ao", "dos", "das",
    "oportunidade", "conhecimento", "sua", "seu", "vai", "anos",
  ],
  es: [
    "usted", "nuestro", "nuestra", "puesto", "buscamos", "desarrollador", "con", "una", "un", "son",
    "también", "experiencia", "trabajar", "trabajará", "equipo", "el", "los", "las", "del", "en", "y",
    "oportunidad", "conocimiento", "su", "años", "somos", "muy",
  ],
};
