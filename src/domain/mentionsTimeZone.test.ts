import { test } from "node:test";
import assert from "node:assert/strict";
import { mentionsTimeZone } from "./mentionsTimeZone.js";

for (const text of [
  "Must overlap with EST hours",
  "work in the PST time zone",
  "timezone: CET",
  "US hours required",
  "nearshore team",
  "LATAM candidates",
  "fuso horário de Brasília",
  "zona horaria de México",
]) {
  test(`time zone signal: ${text}`, () => assert.equal(mentionsTimeZone(text), true));
}

for (const text of ["Remote .NET contract, 6 months", "testing our estimates", "bestselling"]) {
  test(`no time zone signal: ${text}`, () => assert.equal(mentionsTimeZone(text), false));
}
