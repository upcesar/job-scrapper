import { existsSync } from "node:fs";

/** Loads the file into process.env when it exists; does nothing when it doesn't (spec 009). */
export function loadEnv(path = ".env"): void {
  if (existsSync(path)) process.loadEnvFile(path);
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
