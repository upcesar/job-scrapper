import { test } from "node:test";
import assert from "node:assert/strict";
import { PrismaConstraintRepository } from "./PrismaConstraintRepository.js";
import { tempDatabase } from "./testDatabase.js";

const at = new Date("2026-11-27T10:00:00.000Z");
const SEEDS = [
  "not a remote position", "not a fully remote", "no remote option", "occasional onsite", "occasional on-site",
  "occasional office", "initially remote", "90% remote", "80% remote", "70% remote", "60% remote", "50% remote",
  "day remote", "days remote", "rest remote",
];
const newRepo = async () => new PrismaConstraintRepository((await tempDatabase()).prisma);

test("a new database holds the seed phrases, all active", async () => {
  const repo = await newRepo();
  const all = await repo.findAll();

  assert.deepEqual(all.map((c) => c.phrase), SEEDS);
  assert.ok(all.every((c) => c.source === "seed" && c.active && c.postId === null));
  assert.deepEqual(await repo.findActivePhrases(), SEEDS);
});

test("adds once, turns off and on", async () => {
  const repo = await newRepo();
  const row = { phrase: "5 days onsite", source: "ai", active: true, postId: 7, note: null } as const;

  assert.equal(await repo.add(row, at), "added");
  assert.equal(await repo.add({ ...row, active: false }, at), "exists");
  const added = (await repo.findAll()).at(-1)!;
  assert.deepEqual(added, { ...row, id: added.id, createdAt: at });

  assert.equal(await repo.setActive(added.id, false), true);
  assert.ok(!(await repo.findActivePhrases()).includes("5 days onsite"));
  assert.equal(await repo.setActive(added.id, true), true);
  assert.ok((await repo.findActivePhrases()).includes("5 days onsite"));
  assert.equal(await repo.setActive(999, true), false);
});

test("rows without a phrase are all kept", async () => {
  const repo = await newRepo();
  const empty = { phrase: "", source: "ai", active: false, postId: 1, note: "no phrase given" } as const;

  assert.deepEqual([await repo.add(empty, at), await repo.add({ ...empty, postId: 2 }, at)], ["added", "added"]);
});
