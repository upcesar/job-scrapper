import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProfile } from "./Profile.js";

const sections = {
  skills: "## Skills\nC#, .NET, Azure, SQL Server",
  experience: "## Experience\n12 years building back ends for banks and retailers.",
  problems: "## Problems I solve\nSlow APIs, legacy migrations, flaky deployments.",
  location: "## Location\nCity: Lisbon\nCountry: Portugal\nTime zone: WET",
  signature: "## Signature\nAlex Doe\nalex@example.com",
};
const profileText = (parts = sections) => Object.values(parts).join("\n\n");

test("reads every section", () => {
  assert.deepEqual(parseProfile(profileText()), {
    skills: "C#, .NET, Azure, SQL Server",
    experience: "12 years building back ends for banks and retailers.",
    problems: "Slow APIs, legacy migrations, flaky deployments.",
    city: "Lisbon",
    country: "Portugal",
    timeZone: "WET",
    signature: "Alex Doe\nalex@example.com",
  });
});

test("headings are case-insensitive", () => {
  const profile = parseProfile(profileText({ ...sections, skills: "## skills\nC#" }));
  assert.equal(profile.skills, "C#");
});

test("a missing section throws", () => {
  const { experience: _, ...withoutExperience } = sections;
  assert.throws(() => parseProfile(profileText(withoutExperience as typeof sections)), {
    message: 'Profile is missing the "## Experience" section.',
  });
  assert.throws(() => parseProfile(profileText({ ...sections, skills: "## Skills\n   " })), {
    message: 'Profile is missing the "## Skills" section.',
  });
});

test("a missing location line throws", () => {
  assert.throws(() => parseProfile(profileText({ ...sections, location: "## Location\nCity: Lisbon\nTime zone: WET" })), {
    message: 'The "## Location" section needs a "Country:" line.',
  });
});
