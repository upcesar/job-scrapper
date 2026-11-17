import { EXCLUSIONS, SIGNAL_PATTERNS, SIGNALS, type JobSignal } from "./jobOfferRules.js";

export interface JobOfferClassification {
  isJobOffer: boolean;
  signals: JobSignal[];
}

/** Two signals besides salary, and at least one of them says a role is offered. */
const MIN_SIGNALS = 2;

/** Decides whether a post's text offers a job (spec 006). */
export function classifyPost(body: string): JobOfferClassification {
  const text = body.normalize("NFKC").toLowerCase();
  const signals = SIGNALS.filter((signal) => SIGNAL_PATTERNS[signal].some((pattern) => pattern.test(text)));

  const offersRole = signals.includes("hiring") || signals.includes("contract");
  const deciding = signals.filter((signal) => signal !== "salary");
  const excluded = EXCLUSIONS.some((pattern) => pattern.test(text));

  return { isJobOffer: offersRole && deciding.length >= MIN_SIGNALS && !excluded, signals };
}
