/** A problem in the .env text, by line. Messages name lines and keys, never values (spec 010). */
export interface EnvProblem {
  line: number;
  message: string;
}

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/;
const QUOTES = ['"', "'", "`"];

/** Problems Node's loader would silently accept or misread. Empty when the text is fine. */
export function checkEnvText(text: string): EnvProblem[] {
  // UTF-16 text read as UTF-8/latin1 shows NUL bytes, or replacement characters where its BOM was.
  if (text.includes("\u0000") || text.startsWith("�")) {
    return [{ line: 1, message: ".env is saved as UTF-16. Save it as UTF-8 (in PowerShell: Set-Content -Encoding utf8)." }];
  }

  const problems: EnvProblem[] = [];
  const seen = new Set<string>();
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);

  lines.forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed.startsWith("#")) return;

    const match = raw.match(LINE);
    if (!match) {
      problems.push({ line, message: `Line ${line} is not KEY=value.` });
      return;
    }

    const key = match[1]!;
    const value = match[2]!.trim();
    const quote = QUOTES.find((q) => value.startsWith(q));
    if (quote && !value.slice(1).includes(quote)) {
      problems.push({ line, message: `Line ${line}: the value of ${key} has no closing quote.` });
    }
    // Node starts a comment at any unquoted #, so `SMTP_PASS=Xy7#k2` loads as "Xy7". A # after a space reads as a comment.
    if (!quote && /\S#/.test(value)) {
      problems.push({
        line,
        message: `Line ${line}: the value of ${key} contains #; everything from it on is ignored. Put the value in quotes.`,
      });
    }
    if (seen.has(key)) problems.push({ line, message: `Line ${line}: ${key} is set twice; the last value is used.` });
    seen.add(key);
  });

  return problems;
}

/** For each key not in `known`: "<KEY>: unknown setting." plus " Did you mean <K>?" when one is close. */
export function unknownKeys(keys: readonly string[], known: readonly string[]): string[] {
  return keys
    .filter((key) => !known.includes(key))
    .map((key) => {
      const suggestion = closest(key, known);
      return `${key}: unknown setting.${suggestion ? ` Did you mean ${suggestion}?` : ""}`;
    });
}

function closest(key: string, known: readonly string[]): string | undefined {
  const squash = (s: string) => s.replace(/_/g, "").toUpperCase();
  let best: { key: string; distance: number } | undefined;
  for (const candidate of known) {
    const distance = squash(candidate) === squash(key) ? 0 : levenshtein(key.toUpperCase(), candidate);
    if (distance <= 2 && (!best || distance < best.distance)) best = { key: candidate, distance };
  }
  return best?.key;
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length]!;
}
