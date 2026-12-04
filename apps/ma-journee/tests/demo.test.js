import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { creerFetchDemo, CLES_DEMO, MAINTENANT_DEMO } from "../src/demo.js";
import * as agenda from "../src/sources/agenda.js";
import * as mails from "../src/sources/mails.js";
import * as argent from "../src/sources/argent.js";
import * as relances from "../src/sources/relances.js";

const fetch = creerFetchDemo(fileURLToPath(new URL("./fixtures/", import.meta.url)));
const contexte = { cles: CLES_DEMO, maintenant: MAINTENANT_DEMO, fetch, jetonGoogle: async () => "demo" };

test("mode démo : les 4 sources répondent avec des données", async () => {
  for (const [nom, source, attendu] of [
    ["agenda", agenda, 4], ["mails", mails, 4], ["argent", argent, 9], ["relances", relances, 8],
  ]) {
    const r = await source.charger(contexte);
    assert.equal(r.statut, "ok", `${nom} : ${r.erreur}`);
    assert.equal(r.elements.length, attendu, nom);
  }
});

test("mode démo : adresse inconnue → 404, jamais de vrai réseau", async () => {
  const r = await fetch("https://exemple.com/");
  assert.equal(r.status, 404);
});
