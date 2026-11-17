import { chromium, type BrowserContext } from "playwright";

/** Persistent profile so the LinkedIn login survives between runs. */
const PROFILE_DIR = ".browser-profile";

export function launchBrowser(): Promise<BrowserContext> {
  return chromium.launchPersistentContext(PROFILE_DIR, { headless: false });
}
