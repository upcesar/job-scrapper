/** Pure sending rules (spec 010): retry backoff, rolling caps, pacing and Message-IDs. */

const BACKOFF_MS = [5 * 60_000, 30 * 60_000];

/** Wait before retry number `attempt` (1-based) after a temporary failure; null means give up. */
export function backoffDelayMs(attempt: number): number | null {
  return BACKOFF_MS[attempt - 1] ?? null;
}

/** Whether one more e-mail fits under the rolling caps. The daily cap wins when both are hit: its wait is longer. */
export function capsAllow(
  sent: { lastHour: number; lastDay: number },
  caps: { hourly: number; daily: number },
): "ok" | "hourly-cap" | "daily-cap" {
  if (sent.lastDay >= caps.daily) return "daily-cap";
  if (sent.lastHour >= caps.hourly) return "hourly-cap";
  return "ok";
}

/** A random pause between two sends, in whole seconds from minS to maxS, returned in milliseconds. */
export function randomDelayMs(minS: number, maxS: number, random: () => number): number {
  return Math.round(minS + random() * (maxS - minS)) * 1000;
}

/** A Message-ID on the sender's own domain, so replies and retries can be matched to the outbox row. */
export function messageIdFor(uuid: string, fromAddress: string): string {
  const domain = fromAddress.slice(fromAddress.lastIndexOf("@") + 1).toLowerCase();
  return `<${uuid}@${domain}>`;
}
