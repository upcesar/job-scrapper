/** Kinds of evidence that a post offers a job, in the order they are reported. */
export const SIGNALS = ["hiring", "contract", "work_mode", "skills", "email", "salary"] as const;
export type JobSignal = (typeof SIGNALS)[number];

/**
 * Keyword dictionary, matched against NFKC-normalized, lowercased text (spec 006).
 * Mined from 130 labelled posts; use \b wherever a substring would hit the wrong word.
 */
export const SIGNAL_PATTERNS: Record<JobSignal, RegExp[]> = {
  hiring: [
    /hiring/, /job title/, /job role/, /\brole\s*:/, /\bposition\s*:/, /\bopenings?\b/,
    /urgent requirement/, /job type/, /employment type/, /interested candidates/, /\bresumes?\b/,
    /contract available/, /looking for an? [^.\n]{0,40}developer/,
  ],
  // Never the bare word "contract": legal and procurement posts use it constantly.
  contract: [
    /c2c/, /corp to corp/, /\bw-?2\b/, /\b1099\b/, /\bb2b\b/, /freelanc/, /contractor/, /ir35/,
    /months? contract/, /long[- ]term contract/, /contract[- ]to[- ]hire/,
    /contract (role|position|opportunit)/, /#contract(jobs?)?\b/, /type\s*:\s*contract/,
  ],
  work_mode: [
    /remote/, /hybrid/, /\bon-?site\b/, /\bon site\b/, /work mode/, /work from home/, /\bwfh\b/,
    /\bin-?office\b/, /offshore/, /\blocation\s*:/,
  ],
  skills: [
    /required skills/, /key skills/, /skills required/, /technical skills/, /\bskills\s*:/, /must[- ]have/,
    /mandatory/, /requirements/, /years of experience/, /\d\s?\+\s?(years|yrs)\b/, /\bexperience\s*:/,
    /nice to have/, /good to have/, /qualifications/, /responsibilities/, /tech stack/,
  ],
  email: [/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/],
  salary: [
    /salary/, /compensation/, /pay rate/, /\brate\s*:/, /\/\s?(hr|hour)\b/, /per hour/, /hourly/,
    /[$£€]\s?\d/, /\busd\s?\d/, /\d\s?lpa\b/, /per month/, /per day/, /day rate/,
  ],
};

/**
 * Phrases from pitches and advice that reuse job vocabulary.
 * Only add one after checking that no real job post contains it.
 */
export const EXCLUSIONS: RegExp[] = [/partnership/, /hiring manager/, /\bi offer\b/, /bench resources/];
