import { test } from "node:test";
import assert from "node:assert/strict";
import { etatReglages, nettoyerSaisie, CHAMPS } from "../src/reglages.js";

test("etatReglages : n'expose jamais un secret, seulement s'il est renseigné", () => {
  const cles = {
    qontoIdentifiant: "entreprise-1234", qontoCle: "SECRET-QONTO",
    notion: "SECRET-NOTION", basePilotage: "aaa",
    clientId: "client.apps.googleusercontent.com", clientSecret: "SECRET-CLIENT", googleRefresh: "SECRET-REFRESH",
  };
  const etat = etatReglages(cles);
  assert.deepEqual(etat, {
    qontoIdentifiant: "entreprise-1234",
    qontoCle: true,
    notion: true,
    basePilotage: "aaa",
    baseSuivi: "",
    clientId: "client.apps.googleusercontent.com",
    clientSecret: true,
    googleConnecte: true,
  });
  assert.ok(!JSON.stringify(etat).includes("SECRET"));
});

test("etatReglages : coffre vide", () => {
  assert.deepEqual(etatReglages({}), {
    qontoIdentifiant: "", qontoCle: false, notion: false, basePilotage: "", baseSuivi: "",
    clientId: "", clientSecret: false, googleConnecte: false,
  });
});

test("nettoyerSaisie : garde les champs connus, retire espaces et champs vides", () => {
  assert.deepEqual(nettoyerSaisie({
    qontoIdentifiant: "  entreprise-1234 ", qontoCle: "", notion: "  secret_x  ",
    googleRefresh: "injection", inconnu: "x", clientSecret: 42, basePilotage: " ",
  }), { qontoIdentifiant: "entreprise-1234", notion: "secret_x" });
  assert.ok(!CHAMPS.includes("googleRefresh"));
});

test("nettoyerSaisie : entrée qui n'est pas un objet → rien", () => {
  assert.deepEqual(nettoyerSaisie(null), {});
  assert.deepEqual(nettoyerSaisie("texte"), {});
});
