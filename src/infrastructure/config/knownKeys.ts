/** Every setting the app reads, so a typo in .env is reported instead of showing up later as "missing" (spec 010). */
export const KNOWN_ENV_KEYS: readonly string[] = [
  "LLM_PROVIDER",
  "LLM_MODEL",
  "LLM_API_KEY",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "MAIL_FROM_NAME",
  "RESUME_PATH",
  "SEND_DAILY_CAP",
  "SEND_HOURLY_CAP",
  "SEND_DELAY_MIN_S",
  "SEND_DELAY_MAX_S",
  "DB_PATH",
  "LOG_LEVEL",
  "EDITOR",
];
