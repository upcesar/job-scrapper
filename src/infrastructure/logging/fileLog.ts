import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

/** One log file per UTC day, so a run's lines are easy to find by the date in their timestamps. */
export function logFilePath(folder: string, now: Date): string {
  return join(folder, `${now.toISOString().slice(0, 10)}.txt`);
}

/**
 * A ConsoleLogger writer that sends each line to stderr and appends it to `path`. Writes are synchronous, so a line
 * logged just before a crash (such as "E-mail sent") is on disk. If the file fails, the run goes on with stderr only.
 */
export function stderrAndFile(
  path: string,
  stderr: (text: string) => void = (text) => process.stderr.write(text),
): (line: string) => void {
  let fileWorks = true;
  let folderReady = false;
  return (line) => {
    stderr(`${line}\n`);
    if (!fileWorks) return;
    try {
      if (!folderReady) {
        mkdirSync(dirname(path), { recursive: true });
        folderReady = true;
      }
      appendFileSync(path, `${line}\n`, "utf8");
    } catch (error) {
      fileWorks = false;
      const reason = (error as NodeJS.ErrnoException).code ?? String(error);
      stderr(`Could not write the log file ${path} (${reason}); logging to the terminal only.\n`);
    }
  };
}
