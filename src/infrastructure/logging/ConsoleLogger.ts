import type { LogFields, Logger } from "../../application/Logger.js";

const LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LEVELS)[number];

/** Unknown or missing values fall back to "info". */
export function parseLogLevel(value: string | undefined): LogLevel {
  const level = value?.trim().toLowerCase();
  return LEVELS.find((known) => known === level) ?? "info";
}

/** One line per entry, on stderr so program output on stdout stays clean. */
export class ConsoleLogger implements Logger {
  constructor(
    private readonly scope: string,
    private readonly minLevel: LogLevel = "info",
    private readonly write: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
    private readonly now: () => Date = () => new Date(),
  ) {}

  debug(message: string, fields?: LogFields): void {
    this.log("debug", message, fields);
  }

  info(message: string, fields?: LogFields): void {
    this.log("info", message, fields);
  }

  warn(message: string, fields?: LogFields): void {
    this.log("warn", message, fields);
  }

  error(message: string, fields?: LogFields): void {
    this.log("error", message, fields);
  }

  private log(level: LogLevel, message: string, fields: LogFields = {}): void {
    if (LEVELS.indexOf(level) < LEVELS.indexOf(this.minLevel)) return;

    const pairs = Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${key}=${formatValue(value)}`);
    const head = `${this.now().toISOString()} ${level.toUpperCase().padEnd(5)} [${this.scope}] ${message}`;
    this.write([head, ...pairs].join(" "));
  }
}

function formatValue(value: string | number | boolean | null | undefined): string {
  return typeof value === "string" && /[\s"]/.test(value) ? JSON.stringify(value) : String(value);
}
