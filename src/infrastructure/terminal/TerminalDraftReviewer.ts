import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface, type Interface } from "node:readline";
import type { Draft, DraftContent } from "../../application/ContactRepository.js";
import type { DraftReviewer, ReviewDecision } from "../../application/DraftReviewer.js";
import { formatMessage, parseMessage } from "../../domain/messageText.js";

const PROMPT = "[a]pprove [e]dit [s]kip [n]ever [q]uit > ";

/** Only these exact answers count, so "no" or "next" never marks a contact do-not-contact by accident. */
const ANSWERS: Record<string, "approve" | "edit" | "skip" | "never" | "quit"> = {
  a: "approve",
  approve: "approve",
  e: "edit",
  edit: "edit",
  s: "skip",
  skip: "skip",
  n: "never",
  never: "never",
  q: "quit",
  quit: "quit",
};

/**
 * Shows each draft in the terminal and reads the decision (spec 009). Thin I/O, checked by hand.
 * Lines are read through an async iterator so piped input is buffered, not lost between questions.
 */
export class TerminalDraftReviewer implements DraftReviewer {
  private readonly rl: Interface;
  private readonly lines: AsyncIterator<string>;
  private readonly output: NodeJS.WritableStream;
  private readonly editor: string;
  /** Edited text that failed to parse, by draft id, so the next edit starts from it. */
  private readonly unparsed = new Map<number, string>();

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

      switch (ANSWERS[answer.trim().toLowerCase()]) {
        case "approve":
          return { kind: "approve", content };
        case "skip":
          return { kind: "skip" };
        case "never":
          return { kind: "never" };
        case "quit":
          return { kind: "quit" };
        case "edit": {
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
    // After a parse error, reopen what the user wrote rather than the last good version.
    writeFileSync(file, this.unparsed.get(id) ?? formatMessage(content));
    let text: string | undefined;
    try {
      spawnSync(`${this.editor} "${file}"`, { stdio: "inherit", shell: true });
      // Some editors (e.g. Windows 11 Notepad with tabs) return before the file is closed.
      if ((await this.ask("Press Enter when the file is saved. ")) === null) return "Input closed before the edit finished.";
      text = readFileSync(file, "utf8");
      const edited = parseMessage(text);
      this.unparsed.delete(id);
      return { to: edited.to ?? content.to, subject: edited.subject, body: edited.body };
    } catch (error) {
      if (text !== undefined) this.unparsed.set(id, text);
      const message = error instanceof Error ? error.message : String(error);
      return text === undefined ? message : `${message} Press e to fix it; your text is kept.`;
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
