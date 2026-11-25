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

test("candidates advertising themselves are not job offers", () => {
  const seekers = [
    "❌ NOT A HIRING POST\n🚫 NOT FOR BENCH SALES RECRUITERS\nMy next opportunity: Senior .NET Developer. Remote | Hybrid. Contract. 11+ years. 📧 me@mail.com",
    "I'm open to new opportunities! After 11+ years in .NET. Remote contract roles, C2C. Reach me at me@mail.com",
    "I'm looking for my next role as a Technical Lead (.NET). Remote or hybrid, B2B contract. me@mail.com",
    "Open to Work | Senior Software Engineer | Remote contract, 8+ years of experience. me@mail.com",
    "🟢 Open to Remote Contract Work: .NET, 14 years of experience. W2 or C2C. me@mail.com",
    "Hi everyone! I’m #OpenToWork and looking for a remote B2B contract as a Senior .NET Developer. me@mail.com",
    "My notice period just ended. I can start your project tomorrow. Remote, C2C, 8+ years. me@mail.com",
    "Here is what I bring to a remote contract team: .NET 8, Azure. 10+ years of experience. me@mail.com",
    "To my recruiter network: I am available for W2 contract roles, remote. 12+ years of experience. me@mail.com",
  ];

  for (const seeker of seekers) assert.equal(classifyPost(seeker).isJobOffer, false, seeker);
});

test("recruiters who paste #opentowork or ask for candidates open to remote work still offer jobs", () => {
  const offers = [
    "We're Hiring! Senior .NET Developer, contract, remote. Requirements: 8+ years of experience. Send resumes to jobs@acme.io #opentowork #c2c #benchsales",
    "Job Title: AI Agentic Platform Developer. Location: 100% Remote. Contract. Important: Open to remote candidates with any background. Skills: Python. jobs@acme.io",
    "Hiring: .NET developer. Remote, W2 contract. Must have 5+ years of experience. We are looking for a developer who can start ASAP. jobs@acme.io",
  ];

  for (const offer of offers) assert.equal(classifyPost(offer).isJobOffer, true, offer);
});

test("styled Unicode text is read as plain text", () => {
  assert.deepEqual(classifyPost("𝐇𝐢𝐫𝐢𝐧𝐠: .NET dev | 𝐑𝐞𝐦𝐨𝐭𝐞").signals, ["hiring", "work_mode"]);
});

test("short tokens only match as whole words", () => {
  assert.deepEqual(classifyPost("Version aw2b of the onsitex tool").signals, []);
  assert.deepEqual(classifyPost("W-2 only, onsite").signals, ["contract", "work_mode"]);
});
