export type LogFields = Record<string, string | number | boolean | null | undefined>;

/** Port: where the app reports what it is doing. */
export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}
