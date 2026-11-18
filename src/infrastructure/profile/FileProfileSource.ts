import { readFile } from "node:fs/promises";
import type { ProfileSource } from "../../application/ProfileSource.js";

/** Reads the user's profile from a git-ignored file (spec 009). */
export class FileProfileSource implements ProfileSource {
  constructor(private readonly path = "data/profile.md") {}

  async load(): Promise<string> {
    try {
      return await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new Error(`Profile ${this.path} not found. Copy profile.example.md there and fill it in.`);
      }
      throw error;
    }
  }
}
