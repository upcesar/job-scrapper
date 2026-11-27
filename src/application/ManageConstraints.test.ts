import { test } from "node:test";
import assert from "node:assert/strict";
import { Post } from "../domain/Post.js";
import type { Constraint, ConstraintRepository, NewConstraint } from "./ConstraintRepository.js";
import { ManageConstraints } from "./ManageConstraints.js";
import type { PostRepository, StoredPost } from "./PostRepository.js";

const now = new Date("2026-11-27T10:00:00.000Z");

const row = (id: number, fields: Partial<Constraint>): Constraint => ({
  id,
  phrase: "client site",
  source: "ai",
  active: true,
  postId: null,
  note: null,
  createdAt: now,
  ...fields,
});

const post = (id: number, body: string, aiRemote: boolean | null): StoredPost => ({
  id,
  aiRemote,
  post: Post.create({ source: "linkedin", externalId: `urn:${id}`, body }),
});

function setup(rows: Constraint[] = [], posts: StoredPost[] = []) {
  const added: [NewConstraint, Date][] = [];
  const verdicts: [number, boolean | null][] = [];
  const constraints: ConstraintRepository = {
    findAll: async () => rows,
    findActivePhrases: async () => rows.filter((r) => r.active).map((r) => r.phrase),
    async add(constraint, at) {
      if (added.some(([existing]) => existing.phrase === constraint.phrase)) return "exists";
      added.push([constraint, at]);
      return "added";
    },
    async setActive(id, active) {
      const found = rows.find((r) => r.id === id);
      if (found) found.active = active;
      return found !== undefined;
    },
  };
  const repo = {
    findAllWithIds: async () => posts,
    setAiRemote: async (id: number, verdict: boolean | null) => void verdicts.push([id, verdict]),
  } as unknown as PostRepository;
  return { manage: new ManageConstraints(constraints, repo, () => now), added, verdicts, rows };
}

test("adds a normalized user phrase, active", async () => {
  const { manage, added } = setup();

  assert.equal(await manage.add(" 5 Days  Onsite "), "5 days onsite");
  assert.deepEqual(added, [[{ phrase: "5 days onsite", source: "user", active: true, postId: null, note: null }, now]]);
});

test("refuses an empty or repeated phrase", async () => {
  const { manage } = setup();
  await assert.rejects(manage.add("  "), { message: "The phrase must not be empty." });
  await manage.add("5 days onsite");
  await assert.rejects(manage.add("5 Days Onsite"), { message: '"5 days onsite" is already in the table.' });
});

test("refuses an unknown id, and turning on a row without a phrase", async () => {
  const { manage } = setup([row(3, { phrase: "", active: false })]);
  await assert.rejects(manage.set(999, false), { message: "No constraint with id 999." });
  await assert.rejects(manage.set(3, true), { message: "Constraint 3 has no phrase and cannot be turned on." });
});

const judged = () => [
  post(1, "Remote. Work from elsewhere.", false),
  post(2, "Remote, but at the client site.", false),
  post(3, "Remote teams, in our office.", false),
  post(4, "Fully remote, rare client site visits.", true),
];

for (const active of [true, false]) {
  test(`turning off a row that is ${active ? "on" : "off"} lets its posts be judged again`, async () => {
    const { manage, verdicts, rows } = setup([row(1, { postId: 1, active })], judged());

    assert.deepEqual(await manage.set(1, false), { phrase: "client site", cleared: 2 });
    assert.deepEqual(verdicts, [[1, null], [2, null]]);
    assert.equal(rows[0]?.active, false);
  });
}

test("turning off a row without a phrase clears only its own post", async () => {
  const { manage, verdicts } = setup([row(1, { phrase: "", postId: 3, active: false })], judged());

  assert.deepEqual(await manage.set(1, false), { phrase: "", cleared: 1 });
  assert.deepEqual(verdicts, [[3, null]]);
});

test("turning on clears nothing", async () => {
  const { manage, verdicts, rows } = setup([row(1, { postId: 1, active: false })], judged());

  assert.deepEqual(await manage.set(1, true), { phrase: "client site", cleared: 0 });
  assert.deepEqual(verdicts, []);
  assert.equal(rows[0]?.active, true);
});

test("lists the rows", async () => {
  const rows = [row(1, {})];
  assert.deepEqual(await setup(rows).manage.list(), rows);
});
