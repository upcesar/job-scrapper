import { test } from "node:test";
import assert from "node:assert/strict";
import { detectLanguage } from "./detectLanguage.js";

test("English", () => {
  assert.equal(detectLanguage("We are hiring a .NET developer with experience in Azure. You will work with our team."), "en");
});

test("Portuguese", () => {
  assert.equal(
    detectLanguage("Estamos contratando desenvolvedor .NET. Você vai trabalhar com nossa equipe, vaga remota, experiência com Azure."),
    "pt",
  );
});

test("Spanish", () => {
  assert.equal(detectLanguage("Buscamos desarrollador .NET con experiencia. Usted trabajará con nuestro equipo, puesto remoto."), "es");
});

test("a terse keyword post defaults to English", () => {
  assert.equal(detectLanguage("Backend Engineer - Remote UK .Net, C#, Azure"), "en");
});

test("styled Unicode Portuguese", () => {
  assert.equal(detectLanguage("𝐄𝐬𝐭𝐚𝐦𝐨𝐬 𝐜𝐨𝐧𝐭𝐫𝐚𝐭𝐚𝐧𝐝𝐨 desenvolvedor, você vai trabalhar com nossa equipe"), "pt");
});

test("a tie defaults to English", () => {
  assert.equal(detectLanguage("você nossa vaga usted nuestro puesto"), "en");
});
