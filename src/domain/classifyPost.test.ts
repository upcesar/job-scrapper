import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyPost } from "./classifyPost.js";

test("a structured offer is a job offer, with every signal it shows", () => {
  const result = classifyPost(
    "We're Hiring: Senior .NET Developer\nLocation: Remote (USA)\nType: Contract – C2C\n" +
      "Required Skills: C#, Azure, 8+ years\nRate: $70/hr\nSend your resume to jobs@acme.io",
  );

  assert.equal(result.isJobOffer, true);
  assert.deepEqual(result.signals, ["hiring", "contract", "work_mode", "skills", "email", "salary"]);
});

test("contract terms count as an offer without hiring words", () => {
  const result = classifyPost("Calling all .NET devs! 12-month contract, outside IR35, remote. Get in touch.");

  assert.equal(result.isJobOffer, true);
  assert.deepEqual(result.signals, ["contract", "work_mode"]);
});

test("hiring plus contract hashtags is enough", () => {
  assert.equal(classifyPost("Exciting opportunity for a C# developer, let's talk. #hiring #contract #ai").isJobOffer, true);
});

test("a single signal is not enough", () => {
  assert.equal(classifyPost("We are hiring! More soon.").isJobOffer, false);
});

test("salary never decides", () => {
  const result = classifyPost("Now hiring. Pay: $80/hr.");

  assert.equal(result.isJobOffer, false);
  assert.deepEqual(result.signals, ["hiring", "salary"]);
});

test("a legal post about contracts is not a job offer", () => {
  const legal =
    "A signed contract is the foundation of trust. Review every contract clause, payment terms and " +
    "termination rights before you sign. #ContractManagement #Contracts";

  assert.equal(classifyPost(legal).isJobOffer, false);
  assert.deepEqual(classifyPost(legal).signals, []);
});

test("exclusion phrases veto pitches and advice that reuse job vocabulary", () => {
  const pitches = [
    "Looking for IT partnership! Share your C2C requirements, remote or onsite.",
    "Think about the hiring manager reading your resume. Mandatory: a clean README.",
    "I offer remote freelance .NET support. Requirements: none.",
    "Do you have bench resources? Let's work on C2C contract opportunities. Email us at hi@vendor.com",
  ];

  for (const pitch of pitches) assert.equal(classifyPost(pitch).isJobOffer, false, pitch);
});

test("styled Unicode text is read as plain text", () => {
  assert.deepEqual(classifyPost("𝐇𝐢𝐫𝐢𝐧𝐠: .NET dev | 𝐑𝐞𝐦𝐨𝐭𝐞").signals, ["hiring", "work_mode"]);
});

test("short tokens only match as whole words", () => {
  assert.deepEqual(classifyPost("Version aw2b of the onsitex tool").signals, []);
  assert.deepEqual(classifyPost("W-2 only, onsite").signals, ["contract", "work_mode"]);
});
