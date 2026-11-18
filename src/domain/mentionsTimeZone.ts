/** Words that show a post cares about the candidate's time zone (spec 009). Matched as whole words, any case. */
const TIME_ZONE_SIGNALS = [
  "est", "edt", "cst", "cdt", "mst", "pst", "pdt", "gmt", "bst", "cet", "cest", "utc", "brt",
  "time zone", "time zones", "timezone", "timezones", "overlap", "us hours", "business hours",
  "nearshore", "latam", "fuso horário", "zona horaria", "huso horario",
] as const;

const PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${TIME_ZONE_SIGNALS.map((signal) => signal.replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);

/** Whether the post asks about working hours or time zones, which makes the user's location worth mentioning. */
export function mentionsTimeZone(text: string): boolean {
  return PATTERN.test(text.normalize("NFKC"));
}
