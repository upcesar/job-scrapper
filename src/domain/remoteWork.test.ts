import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionsRemoteWork, normalizePhrase, postContainsPhrase, remoteEligibility } from "./remoteWork.js";

const SEEDS = [
  "not a remote position", "not a fully remote", "no remote option", "occasional onsite", "occasional on-site",
  "occasional office", "initially remote", "90% remote", "80% remote", "70% remote", "60% remote", "50% remote",
  "day remote", "days remote", "rest remote",
];
const eligibility = (body: string) => remoteEligibility(body, SEEDS);

for (const body of [
  "Work Mode: 100% Remote", "Location: remote / hybrid", "Remote or on-site", "VAGAS 100% REMOTAS", "Posición remota",
  "Work from home", "WFH role", "Home-office", "Teletrabajo", "𝐑𝐞𝐦𝐨𝐭𝐞 .NET role",
  "Remote role. Experience with hybrid search.", "C# developer, remote", "190% remote-first growth",
]) {
  test(`remote: ${body}`, () => assert.deepEqual(eligibility(body), { remote: true }));
}

for (const body of [
  "Work Mode: 100% Onsite", "Hybrid – 3 days onsite", "Location: Noida", "Great team. #RemoteJobs #WFH",
  "Interview: Remote", "Remote interview, then join our office", "Entrevista remota",
]) {
  test(`no remote mention: ${body}`, () => assert.deepEqual(eligibility(body), { remote: false, reason: "no remote mention" }));
}

const BLOCKED: [string, string][] = [
  ["This is not a remote position", "not a remote position"],
  ["Not a fully remote position", "not a fully remote"],
  ["No remote option", "no remote option"],
  ["Remote, occasional onsite meetings", "occasional onsite"],
  ["Remote with occasional On‑site visits", "occasional on-site"],
  ["Remote, occasional office days", "occasional office"],
  ["Initially remote, then onsite", "initially remote"],
  ...["90", "80", "70", "60", "50"].map((n): [string, string] => [`${n}% Remote`, `${n}% remote`]),
  ["4 days onsite, 1 day remote", "day remote"],
  ["3 days in office, 2 days remote", "days remote"],
  ["8 days onsite per month, rest remote", "rest remote"],
];
for (const [body, phrase] of BLOCKED) {
  test(`blocked: ${body}`, () => assert.deepEqual(eligibility(body), { remote: false, reason: `blocked by "${phrase}"` }));
}

test("phrases are normalized: case, dashes, apostrophes and spaces, keeping line breaks", () => {
  assert.equal(normalizePhrase("  On‑Site –  5\tDays’ \n  Onsite "), "on-site - 5 days' \n onsite");
});

test("phrases match literally and as whole words", () => {
  assert.equal(postContainsPhrase("Remote (US only) c++", "(us only) c++"), true);
  assert.equal(postContainsPhrase("Remote onsiteless", "onsite"), false);
  assert.equal(postContainsPhrase("Remote role", ""), false);
});

test("a phrase does not match across a line break or inside a hashtag", () => {
  assert.equal(postContainsPhrase("Contract: 3 days\nRemote", "days remote"), false);
  assert.equal(postContainsPhrase("Great role #OnsiteJobs", "onsitejobs"), false);
});

test("remote-work words by language", () => {
  assert.equal(mentionsRemoteWork("I work 100% remotely", "en"), true);
  assert.equal(mentionsRemoteWork("Trabalho em home office", "pt"), true);
  assert.equal(mentionsRemoteWork("Hago teletrabajo", "es"), true);
  assert.equal(mentionsRemoteWork("I work from Curitiba", "en"), false);
});

// From the final review: common remote wordings that capture would have thrown away.
for (const body of ["Work from anywhere", "Telework position", "Vaga Homeoffice", "Trabajo desde casa"]) {
  test(`remote: ${body}`, () => assert.deepEqual(eligibility(body), { remote: true }));
}
