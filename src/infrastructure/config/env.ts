import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { parseEnv } from "node:util";
import { checkEnvText, unknownKeys } from "./envFile.js";
import { KNOWN_ENV_KEYS } from "./knownKeys.js";

/** A .env the app refuses to load. The message is one line and never contains a value. */
export class EnvFileError extends Error {}

/** Problems that only warn: the file still loads as Node reads it. */
const WARNING = /is set twice|contains #/;

/**
 * Reads, checks, then applies the file (spec 010); values already in `env` win. Returns warnings
 * (unknown or duplicate keys). No file → []. Not process.loadEnvFile: it keeps a UTF-8 BOM inside the
 * first key's name and silently accepts broken lines.
 */
export function loadEnv(path = ".env", env: Record<string, string | undefined> = process.env): string[] {
  if (!existsSync(path)) return [];

  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    throw new EnvFileError(`Could not read .env: ${(error as NodeJS.ErrnoException).code ?? "unknown error"}.`);
  }

  // latin1 keeps NUL bytes visible, which is how checkEnvText recognises UTF-16.
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff) || bytes.includes(0);
  const text = utf16 ? `\u0000${bytes.toString("latin1")}` : bytes.toString("utf8");

  const problems = checkEnvText(text);
  const errors = problems.filter((problem) => !WARNING.test(problem.message));
  if (errors.length > 0) throw new EnvFileError(`.env has problems: ${errors.map((p) => p.message).join(" ")}`);

  const parsed = parseEnv(text.replace(/^﻿/, ""));
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) env[key] = value;
  }

  return [
    ...problems.filter((problem) => WARNING.test(problem.message)).map((p) => p.message),
    ...unknownKeys(Object.keys(parsed), KNOWN_ENV_KEYS),
  ];
}

export interface LlmConfig {
  provider: string;
  model: string;
  apiKey: string;
}

/** Throws for the first missing or blank value. The message names the setting, never a value. */
export function readLlmConfig(env: Record<string, string | undefined> = process.env): LlmConfig {
  const read = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Missing ${name} in .env. See "Settings (.env)" in the README.`);
    return value;
  };
  return { provider: read("LLM_PROVIDER"), model: read("LLM_MODEL"), apiKey: read("LLM_API_KEY") };
}

/** Days a company is left alone after an e-mail (spec 015). Default 30; 0 turns the company checks off. */
export function readSameCompanyDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env.SAME_COMPANY_DAYS?.trim();
  if (!raw) return 30;
  if (!/^\d+$/.test(raw) || Number(raw) > 3650) throw new Error("SAME_COMPANY_DAYS must be a whole number of days from 0 to 3650.");
  return Number(raw);
}

export interface SendConfig {
  smtp: { host: string; port: number; user: string; pass: string };
  fromName: string;
  resumePath: string;
  caps: { daily: number; hourly: number };
  delay: { minS: number; maxS: number };
}

/** Reads the sending settings (spec 010). Throws one line naming the setting, never its value. */
export function readSendConfig(env: Record<string, string | undefined> = process.env): SendConfig {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Missing ${name} in .env. See "Settings (.env)" in the README.`);
    return value;
  };
  const whole = (name: string, fallback: number, min: number, max: number, rule: string): number => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!/^\d+$/.test(raw) || value < min || value > max) throw new Error(`${name} must be a whole number ${rule}.`);
    return value;
  };

  const user = required("SMTP_USER");
  const pass = required("SMTP_PASS");
  const fromName = required("MAIL_FROM_NAME");
  const resumePath = required("RESUME_PATH");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user)) throw new Error("SMTP_USER must be an e-mail address.");

  const port = whole("SMTP_PORT", 465, 1, 65535, "from 1 to 65535");
  const atLeastOne = (name: string, fallback: number) => whole(name, fallback, 1, Number.MAX_SAFE_INTEGER, "of at least 1");
  const daily = atLeastOne("SEND_DAILY_CAP", 15);
  const hourly = atLeastOne("SEND_HOURLY_CAP", 10);
  const minS = whole("SEND_DELAY_MIN_S", 30, 0, Number.MAX_SAFE_INTEGER, "of at least 0");
  const maxS = whole("SEND_DELAY_MAX_S", 90, 0, Number.MAX_SAFE_INTEGER, "of at least 0");
  if (minS > maxS) throw new Error("SEND_DELAY_MIN_S must not be greater than SEND_DELAY_MAX_S.");

  return {
    smtp: { host: env.SMTP_HOST?.trim() || "smtp.hostinger.com", port, user, pass },
    fromName,
    resumePath,
    caps: { daily, hourly },
    delay: { minS, maxS },
  };
}

const RESUME_MAX_BYTES = 5 * 1024 * 1024;

/** The resume is attached to every e-mail, so it is checked before anything is sent (spec 010). */
export function checkResume(path: string): { path: string; fileName: string } {
  let size: number;
  try {
    const stats = statSync(path);
    if (!stats.isFile()) throw new Error("not a file");
    size = stats.size;
  } catch {
    throw new Error(`Resume not found at ${path}. Set RESUME_PATH in .env.`);
  }
  if (extname(path).toLowerCase() !== ".pdf") throw new Error(`The resume must be a PDF: ${path}.`);
  if (size > RESUME_MAX_BYTES) throw new Error(`The resume is larger than 5 MB: ${path}.`);
  return { path, fileName: basename(path) };
}
