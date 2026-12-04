import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { charger, extraireRelances, extraireCommissions, BASE_PILOTAGE, BASE_SUIVI } from "../src/sources/relances.js";

const lire = (nom) => JSON.parse(readFileSync(new URL(`./fixtures/${nom}`, import.meta.url), "utf8"));
const pilotage1 = lire("notion-pilotage-1.json");
const pilotage2 = lire("notion-pilotage-2.json");
const suivi = lire("notion-suivi.json");
const pagesPilotage = [...pilotage1.results, ...pilotage2.results];

// 4 décembre 2026, 9 h à Paris.
const MAINTENANT = new Date("2026-12-04T08:00:00Z");
const parTitre = (lignes, titre) => lignes.filter((l) => l.titre === titre);

test("relance en retard : rouge avec le nombre de jours", () => {
  const [l] = parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Relance en retard");
  assert.equal(l.alerte, "rouge");
  assert.equal(l.detail, "À relancer — en retard de 3 j");
  assert.equal(l.date, "2026-12-01");
  assert.match(l.lien, /^https:\/\/www\.notion\.so\//);
});

test("relance du jour : affichée sans alerte", () => {
  const [l] = parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Relance aujourd'hui");
  assert.equal(l.alerte, undefined);
  assert.equal(l.detail, "À relancer aujourd'hui");
});

test("relance future : non affichée", () => {
  assert.equal(parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Relance future").length, 0);
});

test("RDV dans les 7 jours : affiché avec l'heure de Paris ; au-delà : non", () => {
  const lignes = extraireRelances(pagesPilotage, MAINTENANT);
  const [l] = parTitre(lignes, "RDV proche");
  assert.equal(l.detail, "RDV prévu le 09/12 à 14:00");
  assert.equal(l.alerte, undefined);
  assert.equal(parTitre(lignes, "RDV lointain").length, 0);
});

test("échéance dans les 45 jours : orange", () => {
  const [l] = parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Échéance proche");
  assert.equal(l.alerte, "orange");
  assert.equal(l.date, "2027-01-15");
  assert.equal(l.detail, "Échéance du contrat le 15/01 (dans 42 j)");
});

test("échéance dépassée de moins de 15 jours : rouge", () => {
  const [l] = parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Échéance passée");
  assert.equal(l.alerte, "rouge");
  assert.equal(l.detail, "Échéance du contrat dépassée depuis 9 j (25/11)");
});

test("échéance lointaine, trop ancienne ou incalculable : non affichée", () => {
  const lignes = extraireRelances(pagesPilotage, MAINTENANT);
  for (const t of ["Échéance lointaine", "Échéance trop ancienne", "Sans durée"]) {
    assert.equal(parTitre(lignes, t).length, 0, t);
  }
});

test("lignes exclues : Terminé, Config, statuts BNI, étape Perdu", () => {
  const lignes = extraireRelances(pagesPilotage, MAINTENANT);
  for (const t of ["Terminé", "Config", "Membre BNI", "Prospect BNI", "Activité BNI", "Perdu"]) {
    assert.equal(parTitre(lignes, t).length, 0, t);
  }
});

test("statut vide : la ligne reste suivie", () => {
  const [l] = parTitre(extraireRelances(pagesPilotage, MAINTENANT), "Statut vide");
  assert.equal(l.alerte, "rouge");
});

test("une durée non entière est ignorée sans planter", () => {
  const page = structuredClone(pilotage1.results[5]);
  page.properties["Durée mois"].number = 1.5;
  assert.deepEqual(extraireRelances([page], MAINTENANT), []);
});

test("commissions BNI : à facturer, puis en attente, puis masquées", () => {
  const lignes = extraireCommissions(suivi.results);
  assert.deepEqual(lignes.map((l) => [l.titre, l.detail, l.alerte]), [
    ["BNI — commission Dupont Plomberie", "À facturer · 120 €", "orange"],
    ["BNI — commission Martin Conseil", "En attente de paiement", undefined],
  ]);
});

// --- charger : appels Notion simulés ---------------------------------------

function fauxFetch(reponses) {
  const appels = [];
  const f = async (url, options) => {
    appels.push({ url, options, corps: JSON.parse(options.body) });
    const r = reponses(url, JSON.parse(options.body));
    if (r instanceof Error) throw r;
    return { ok: r.status === 200, status: r.status, json: async () => r.corps };
  };
  f.appels = appels;
  return f;
}

const reponsesNormales = (url, corps) => {
  if (url.includes(BASE_SUIVI)) return { status: 200, corps: suivi };
  return { status: 200, corps: corps.start_cursor === "curseur-page-2" ? pilotage2 : pilotage1 };
};

test("charger : lit les deux bases, suit la pagination, trie rouge → orange → reste", async () => {
  const fetch = fauxFetch(reponsesNormales);
  const r = await charger({ cles: { notion: "secret_test" }, maintenant: MAINTENANT, fetch });

  assert.equal(r.statut, "ok");
  assert.deepEqual(r.elements.map((l) => l.titre), [
    "Échéance passée",
    "Relance en retard",
    "Statut vide",
    "BNI — commission Dupont Plomberie",
    "Échéance proche",
    "BNI — commission Martin Conseil",
    "Relance aujourd'hui",
    "RDV proche",
  ]);
  assert.deepEqual(r.resume, { relances: 6, commissions: 2 });
});

test("charger : en-têtes Notion, appels à la suite, filtre Commission BNI côté serveur", async () => {
  const fetch = fauxFetch(reponsesNormales);
  await charger({ cles: { notion: "secret_test" }, maintenant: MAINTENANT, fetch });

  assert.equal(fetch.appels.length, 3);
  for (const a of fetch.appels) {
    assert.equal(a.options.method, "POST");
    assert.equal(a.options.headers.Authorization, "Bearer secret_test");
    assert.equal(a.options.headers["Notion-Version"], "2022-06-28");
  }
  assert.ok(fetch.appels[0].url.endsWith(`/v1/databases/${BASE_PILOTAGE}/query`));
  assert.equal(fetch.appels[1].corps.start_cursor, "curseur-page-2");
  assert.deepEqual(fetch.appels[2].corps.filter, { property: "Type", select: { equals: "Commission BNI" } });
});

test("charger : identifiants de bases remplaçables depuis les réglages", async () => {
  const fetch = fauxFetch(() => ({ status: 200, corps: { results: [], has_more: false, next_cursor: null } }));
  await charger({ cles: { notion: "x", basePilotage: "aaa", baseSuivi: "bbb" }, maintenant: MAINTENANT, fetch });
  assert.ok(fetch.appels[0].url.includes("/databases/aaa/"));
  assert.ok(fetch.appels[1].url.includes("/databases/bbb/"));
});

const casErreur = [
  ["jeton absent", null, null, "Notion : accès non configuré → Réglages"],
  ["401", "x", { status: 401, corps: {} }, "Notion : accès refusé → Réglages"],
  ["404", "x", { status: 404, corps: {} }, "Notion : base introuvable ou non partagée avec l'intégration → Réglages"],
  ["429", "x", { status: 429, corps: {} }, "Notion : trop de requêtes, réessaie dans une minute"],
  ["500", "x", { status: 500, corps: {} }, "Notion : erreur du service (500)"],
  ["réseau coupé", "x", new TypeError("fetch failed"), "Notion : pas de connexion"],
];

for (const [nom, jeton, reponse, message] of casErreur) {
  test(`charger : ${nom} → statut erreur lisible, jamais d'exception`, async () => {
    const fetch = fauxFetch(() => reponse);
    const r = await charger({ cles: { notion: jeton }, maintenant: MAINTENANT, fetch });
    assert.deepEqual(r, { statut: "erreur", elements: [], erreur: message });
    if (!jeton) assert.equal(fetch.appels.length, 0);
  });
}
