import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { checkEnvText, unknownKeys } from "./envFile.js";
import { KNOWN_ENV_KEYS } from "./knownKeys.js";

/** A .env the app refuses to load. The message is one line and never contains a value. */
export class EnvFileError extends Error {}

const DUPLICATE = /is set twice/;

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
  const errors = problems.filter((problem) => !DUPLICATE.test(problem.message));
  if (errors.length > 0) throw new EnvFileError(`.env has problems: ${errors.map((p) => p.message).join(" ")}`);

  const parsed = parseEnv(text.replace(/^﻿/, ""));
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) env[key] = value;
  }

  return [
    ...problems.filter((problem) => DUPLICATE.test(problem.message)).map((p) => p.message),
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
