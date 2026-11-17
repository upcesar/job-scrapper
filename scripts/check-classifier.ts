// Dev tool (spec 006): compares the job-offer rule with hand labels in data/labels.json.
// Usage: npm run check:classifier
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { classifyPost } from "../src/domain/classifyPost.js";

interface Labels {
  jobOffer: number[];
  notJobOffer: number[];
}

const labels = JSON.parse(readFileSync("data/labels.json", "utf8")) as Labels;
const db = new DatabaseSync("data/posts.db", { readOnly: true });
const posts = db.prepare("SELECT id, author_name, body FROM posts ORDER BY id").all() as unknown as {
  id: number;
  author_name: string | null;
  body: string;
}[];

const expected = new Map<number, boolean>([
  ...labels.jobOffer.map((id) => [id, true] as const),
  ...labels.notJobOffer.map((id) => [id, false] as const),
]);
const falsePositives: string[] = [];
const missed: string[] = [];
let unlabelled = 0;

for (const post of posts) {
  const label = expected.get(post.id);
  if (label === undefined) {
    unlabelled++;
    continue;
  }
  const { isJobOffer, signals } = classifyPost(post.body);
  const line = `#${post.id} ${post.author_name ?? "?"} [${signals.join(", ")}]`;
  if (isJobOffer && !label) falsePositives.push(line);
  if (!isJobOffer && label) missed.push(line);
}

const offers = [...expected.values()].filter(Boolean).length;
console.log(`Labelled: ${expected.size} (${offers} job offers). Unlabelled posts skipped: ${unlabelled}`);
console.log(`Offers found: ${offers - missed.length}/${offers}`);
console.log(`False positives: ${falsePositives.length}`);
for (const line of falsePositives) console.log(`  ${line}`);
console.log(`Missed offers: ${missed.length}`);
for (const line of missed) console.log(`  ${line}`);
process.exitCode = falsePositives.length + missed.length > 0 ? 1 : 0;
