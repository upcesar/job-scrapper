import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface, type Interface } from "node:readline";
import type { Draft, DraftContent } from "../../application/ContactRepository.js";
import type { DraftReviewer, ReviewDecision } from "../../application/DraftReviewer.js";
import { formatMessage, parseMessage } from "../../domain/messageText.js";

const PROMPT = "[a]pprove [e]dit [s]kip [n]ever [q]uit > ";

/**
 * Shows each draft in the terminal and reads the decision (spec 009). Thin I/O, checked by hand.
 * Lines are read through an async iterator so piped input is buffered, not lost between questions.
 */
export class TerminalDraftReviewer implements DraftReviewer {
  private readonly rl: Interface;
  private readonly lines: AsyncIterator<string>;
  private readonly output: NodeJS.WritableStream;
  private readonly editor: string;

  constructor(options: { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream; editor?: string } = {}) {
    this.output = options.output ?? process.stdout;
    this.rl = createInterface({ input: options.input ?? process.stdin, terminal: false });
    this.lines = this.rl[Symbol.asyncIterator]();
    this.editor = options.editor ?? process.env.EDITOR ?? (process.platform === "win32" ? "notepad" : "vi");
  }

  async review(draft: Draft, position: { index: number; total: number }, problem?: string): Promise<ReviewDecision> {
    let content: DraftContent = { to: draft.to, subject: draft.subject, body: draft.body };
    let notice = problem;

    for (;;) {
      this.show(draft, content, position, notice);
      notice = undefined;
      const answer = await this.ask(PROMPT);
      if (answer === null) return { kind: "quit" };

      switch (answer.trim().toLowerCase()[0]) {
        case "a":
          return { kind: "approve", content };
        case "s":
          return { kind: "skip" };
        case "n":
          return { kind: "never" };
        case "q":
          return { kind: "quit" };
        case "e": {
          const edited = await this.edit(draft.id, content);
          if (typeof edited === "string") notice = edited;
          else content = edited;
          break;
        }
        default:
          this.write("Type a, e, s, n or q.\n");
      }
    }
  }

  close(): void {
    this.rl.close();
  }

  private show(draft: Draft, content: DraftContent, position: { index: number; total: number }, notice?: string): void {
    const lines = [
      "",
      "─".repeat(80),
      `Draft ${position.index} of ${position.total} → ${content.to} (${draft.contactName ?? "no name"}) [${draft.language}]`,
      ...draft.posts.map((post) => `  ${post.url ?? `post #${post.id}`}`),
      ...draft.warnings.map((warning) => `! ${warning}`),
      ...(notice ? [`! ${notice}`] : []),
      "",
      `Subject: ${content.subject}`,
      "",
      content.body,
      "",
    ];
    this.write(`${lines.join("\n")}\n`);
  }

  /** Opens the draft in the editor. Returns the edited content, or the reason it could not be read. */
  private async edit(id: number, content: DraftContent): Promise<DraftContent | string> {
    const file = join(tmpdir(), `job-scrapper-draft-${id}.txt`);
    writeFileSync(file, formatMessage(content));
    try {
      spawnSync(`${this.editor} "${file}"`, { stdio: "inherit", shell: true });
      // Some editors (e.g. Windows 11 Notepad with tabs) return before the file is closed.
      if ((await this.ask("Press Enter when the file is saved. ")) === null) return "Input closed before the edit finished.";
      const edited = parseMessage(readFileSync(file, "utf8"));
      return { to: edited.to ?? content.to, subject: edited.subject, body: edited.body };
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      rmSync(file, { force: true });
    }
  }

  /** The next input line, or null at end of input. */
  private async ask(question: string): Promise<string | null> {
    this.write(question);
    const next = await this.lines.next();
    return next.done ? null : next.value;
  }

  private write(text: string): void {
    this.output.write(text);
  }
}
