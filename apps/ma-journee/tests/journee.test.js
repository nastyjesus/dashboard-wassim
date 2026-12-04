import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { creerCache } from "../src/cache.js";
import { creerJournee, NOMS_SOURCES } from "../src/journee.js";
import { CoffreIllisible } from "../src/coffre.js";

let dossier;
beforeEach(async () => {
  dossier = await mkdtemp(path.join(tmpdir(), "journee-"));
});

const MAINTENANT = new Date("2026-12-04T08:00:00Z");
const ok = (titre) => ({ statut: "ok", elements: [{ titre, detail: "d", lien: "https://app.qonto.com" }], resume: { n: 1 } });
const ko = (message) => ({ statut: "erreur", elements: [], erreur: message });

test("cache : absent → null ; écrit puis relu avec l'heure de lecture", async () => {
  const cache = creerCache({ dossier });
  assert.equal(await cache.lire("argent"), null);
  await cache.ecrire("argent", ok("A"), MAINTENANT);
  assert.deepEqual(await cache.lire("argent"), {
    elements: ok("A").elements, resume: { n: 1 }, lu_a: "2026-12-04T08:00:00.000Z",
  });
});

test("cache : nom de source inconnu refusé (pas de chemin arbitraire)", async () => {
  const cache = creerCache({ dossier });
  await assert.rejects(cache.ecrire("../../evil", ok("A"), MAINTENANT), /source inconnue/);
  assert.deepEqual(await readdir(dossier), []);
});

function journeeAvec(sources, cles = { notion: "x" }) {
  const recu = [];
  const journee = creerJournee({
    sources: Object.fromEntries(Object.entries(sources).map(([nom, charger]) => [nom, {
      charger: async (contexte) => { recu.push([nom, contexte]); return charger(contexte); },
    }])),
    coffre: { lire: async () => (cles instanceof Error ? Promise.reject(cles) : cles) },
    cache: creerCache({ dossier }),
    fetch: "fetch-injecte",
    jetonGoogle: "jeton-injecte",
    maintenant: () => MAINTENANT,
  });
  return { journee, recu };
}

test("chargerTout : les 4 sources reçoivent clés, heure, fetch et jeton", async () => {
  const { journee, recu } = journeeAvec(Object.fromEntries(NOMS_SOURCES.map((n) => [n, () => ok(n)])));
  const r = await journee.chargerTout();

  assert.deepEqual(Object.keys(r).sort(), [...NOMS_SOURCES].sort());
  assert.equal(recu.length, 4);
  for (const [, contexte] of recu) {
    assert.deepEqual(contexte.cles, { notion: "x" });
    assert.equal(contexte.maintenant, MAINTENANT);
    assert.equal(contexte.fetch, "fetch-injecte");
    assert.equal(contexte.jetonGoogle, "jeton-injecte");
  }
  assert.equal(r.agenda.lu_a, "2026-12-04T08:00:00.000Z");
});

test("chargerTout : une source en panne n'empêche pas les autres", async () => {
  const { journee } = journeeAvec({
    agenda: () => ok("rdv"),
    mails: () => { throw new Error("bug imprévu"); },
    argent: () => ko("Qonto : accès refusé → Réglages"),
    relances: () => ok("relance"),
  });
  const r = await journee.chargerTout();
  assert.equal(r.agenda.statut, "ok");
  assert.equal(r.relances.statut, "ok");
  assert.deepEqual(r.mails, { statut: "erreur", elements: [], erreur: "Mails : erreur inattendue (bug imprévu)", cache: null });
  assert.equal(r.argent.erreur, "Qonto : accès refusé → Réglages");
});

test("charger : en erreur, renvoie les dernières données réussies avec leur heure", async () => {
  let panne = false;
  const { journee } = journeeAvec({ argent: () => (panne ? ko("Qonto : pas de connexion") : ok("virement")) });
  await journee.charger("argent");
  panne = true;
  const r = await journee.charger("argent");
  assert.equal(r.statut, "erreur");
  assert.equal(r.erreur, "Qonto : pas de connexion");
  assert.deepEqual(r.cache.elements.map((l) => l.titre), ["virement"]);
  assert.equal(r.cache.lu_a, "2026-12-04T08:00:00.000Z");
});

test("charger : nom de source inconnu refusé", async () => {
  const { journee } = journeeAvec({ argent: () => ok("x") });
  await assert.rejects(journee.charger("constructor"), /source inconnue/);
});

test("coffre illisible : chaque bloc affiche le message du coffre", async () => {
  const { journee, recu } = journeeAvec(Object.fromEntries(NOMS_SOURCES.map((n) => [n, () => ok(n)])), new CoffreIllisible());
  const r = await journee.chargerTout();
  assert.equal(recu.length, 0);
  for (const nom of NOMS_SOURCES) {
    assert.equal(r[nom].erreur, "Coffre des clés illisible : réenregistre tes accès dans Réglages");
  }
});
