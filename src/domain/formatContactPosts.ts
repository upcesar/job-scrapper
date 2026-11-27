import { previewWords } from "./previewWords.js";

export interface ContactPostsInput {
  id: number;
  name: string | null;
  email: string;
  posts: { id: number; postedAt: Date | null; body: string }[];
}

const DESCRIPTION_WORDS = 10;

/**
 * The `--contact <id|email> --posts` output (spec 013): the contact line, then the post count and a table of
 * id, date and first words, or "No post found" when the contact has none.
 */
export function formatContactPosts(contact: ContactPostsInput): string {
  const lines = [`contact: ${contact.id} - ${contact.name ?? "-"} - ${contact.email}`, ""];
  if (contact.posts.length === 0) return [...lines, "No post found"].join("\n");

  lines.push(`${contact.posts.length} ${contact.posts.length === 1 ? "Post" : "Posts"}:`);
  const rows = [...contact.posts]
    .sort((a, b) => (b.postedAt?.getTime() ?? -Infinity) - (a.postedAt?.getTime() ?? -Infinity))
    .map((post) => [String(post.id), post.postedAt?.toISOString().slice(0, 10) ?? "unknown", previewWords(post.body, DESCRIPTION_WORDS)]);
  const header = ["post id", "post date", "post description"];
  const widths = header.map((cell, i) => Math.max(cell.length, ...rows.map((row) => row[i]!.length)));
  const line = (cells: string[]) => `| ${cells.map((cell, i) => cell.padEnd(widths[i]!)).join(" | ")} |`;

  lines.push(line(header), `|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`, ...rows.map(line));
  return lines.join("\n");
}
