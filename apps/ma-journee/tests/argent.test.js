import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { charger, encaisseDuMois, virementsRecents, rapprocher, nomClient, normaliser } from "../src/sources/argent.js";

const lire = (nom) => JSON.parse(readFileSync(new URL(`./fixtures/${nom}`, import.meta.url), "utf8"));
const organisation = lire("qonto-organisation.json");
const tx1 = lire("qonto-transactions-1.json");
const tx2 = lire("qonto-transactions-2.json");
const factures = lire("qonto-factures.json");
const credits = [...tx1.transactions, ...tx2.transactions];

// 4 décembre 2026, 9 h à Paris.
const MAINTENANT = new Date("2026-12-04T08:00:00Z");
const ESPACE = /[\s  ]/g;
const simplifier = (t) => t.replace(ESPACE, " ");

test("normaliser : sans accents, sans casse, ponctuation en espaces", () => {
  assert.equal(normaliser("  Élodie   LEFÈVRE-Martin, S.A.S "), "elodie lefevre martin s a s");
});

test("nomClient : société, particulier, client absent", () => {
  assert.equal(nomClient({ type: "company", name: "Duo SAS" }), "Duo SAS");
  assert.equal(nomClient({ type: "individual", first_name: "Élodie", last_name: "Lefèvre" }), "Élodie Lefèvre");
  assert.equal(nomClient(undefined), "(client inconnu)");
});

test("encaisseDuMois : crédits du mois civil parisien, en centimes", () => {
  // 1 200 + 500 + 300 (réglé le 30/11 à 23 h 30 UTC = 1er décembre à Paris)
  assert.equal(encaisseDuMois(credits, MAINTENANT), 200000);
});

test("virementsRecents : 7 derniers jours, du plus récent au plus ancien", () => {
  const lignes = virementsRecents(credits, MAINTENANT);
  assert.deepEqual(lignes.map((l) => [l.titre, l.date]), [
    ["Dupont Plomberie", "2026-12-03"],
    ["VIR MARTIN CONSEIL", "2026-12-02"],
    ["Client Hors Facture", "2026-12-01"],
  ]);
  assert.equal(simplifier(lignes[0].detail), "Virement reçu · 1 200 €");
  assert.equal(lignes[0].lien, "https://app.qonto.com");
});

function resultatPour(numero, lignes) {
  return lignes.find((l) => l.titre.endsWith(numero));
}

test("rapprocher : virement correspondant → payée, avec sa date", () => {
  const lignes = rapprocher(factures.client_invoices, credits, MAINTENANT);
  const f1 = resultatPour("F-2026-00101", lignes);
  assert.equal(f1.titre, "Dupont Plomberie — F-2026-00101");
  assert.equal(simplifier(f1.detail), "Payée (virement du 03/12) · 1 200 €");
  assert.equal(f1.alerte, undefined);
  assert.equal(f1.lien, "https://pay.qonto.com/invoices/f1");
});

test("rapprocher : montant différent → impayée, rouge au-delà de 30 j", () => {
  const f2 = resultatPour("F-2026-00102", rapprocher(factures.client_invoices, credits, MAINTENANT));
  assert.equal(simplifier(f2.detail), "Impayée · 600 € · retard 35 j");
  assert.equal(f2.alerte, "rouge");
});

test("rapprocher : virement antérieur à la facture → impayée, pas encore échue", () => {
  const f3 = resultatPour("F-2026-00103", rapprocher(factures.client_invoices, credits, MAINTENANT));
  assert.equal(simplifier(f3.detail), "Impayée · 800 € · échéance le 15/12");
  assert.equal(f3.alerte, undefined);
});

test("rapprocher : particulier, accents et ordre du libellé bancaire", () => {
  const f4 = resultatPour("F-2026-00104", rapprocher(factures.client_invoices, credits, MAINTENANT));
  assert.equal(f4.titre, "Élodie Lefèvre — F-2026-00104");
  assert.equal(simplifier(f4.detail), "Payée (virement du 10/10) · 300 €");
});

test("rapprocher : un virement ne paie qu'une facture (la plus ancienne)", () => {
  const lignes = rapprocher(factures.client_invoices, credits, MAINTENANT);
  assert.equal(simplifier(resultatPour("F-2026-00105", lignes).detail), "Payée (virement du 20/11) · 100 €");
  const f6 = resultatPour("F-2026-00106", lignes);
  assert.equal(simplifier(f6.detail), "Impayée · 100 € · retard 4 j");
  assert.equal(f6.alerte, "orange");
});

test("rapprocher : client différent avec le même montant → impayée", () => {
  const facture = { ...factures.client_invoices[0], number: "F-X", client: { type: "company", name: "Autre Client" } };
  const [l] = rapprocher([facture], credits, MAINTENANT);
  assert.match(l.detail, /^Impayée/);
});

test("rapprocher : sans date d'échéance, le retard part de l'émission", () => {
  const facture = { ...factures.client_invoices[1], due_date: null };
  const [l] = rapprocher([facture], [], MAINTENANT);
  assert.equal(simplifier(l.detail), "Impayée · 600 € · retard 50 j");
});

// --- charger : appels Qonto simulés ----------------------------------------

function fauxFetch(reponses) {
  const appels = [];
  const f = async (url, options) => {
    const u = new URL(url);
    appels.push({ url: u, options });
    const r = reponses(u);
    if (r instanceof Error) throw r;
    return { ok: r.status === 200, status: r.status, json: async () => r.corps };
  };
  f.appels = appels;
  return f;
}

const normales = (u) => {
  if (u.pathname === "/v2/organization") return { status: 200, corps: organisation };
  if (u.pathname === "/v2/client_invoices") return { status: 200, corps: factures };
  if (u.pathname === "/v2/transactions") return { status: 200, corps: u.searchParams.get("page") === "2" ? tx2 : tx1 };
  return { status: 404, corps: {} };
};

const CLES = { qontoIdentifiant: "entreprise-test-1234", qontoCle: "cle-secrete" };

test("charger : en-tête d'authentification Qonto, sans Basic", async () => {
  const fetch = fauxFetch(normales);
  await charger({ cles: CLES, maintenant: MAINTENANT, fetch });
  for (const a of fetch.appels) {
    assert.equal(a.options.headers.Authorization, "entreprise-test-1234:cle-secrete");
    assert.equal(a.url.origin, "https://thirdparty.qonto.com");
  }
});

test("charger : seul le compte actif interne est lu, crédits réglés, pagination suivie", async () => {
  const fetch = fauxFetch(normales);
  await charger({ cles: CLES, maintenant: MAINTENANT, fetch });
  const appelsTx = fetch.appels.filter((a) => a.url.pathname === "/v2/transactions");
  assert.equal(appelsTx.length, 2);
  for (const a of appelsTx) {
    const p = a.url.searchParams;
    assert.equal(p.get("bank_account_id"), "compte-principal");
    assert.equal(p.get("side"), "credit");
    assert.deepEqual(p.getAll("status[]"), ["completed"]);
    // Plus vieille facture impayée émise le 01/10 → lecture depuis la veille (marge de fuseau).
    assert.equal(p.get("settled_at_from"), "2026-09-30T00:00:00.000Z");
    assert.equal(p.get("settled_at_to"), "2026-12-04T08:00:00.000Z");
    assert.equal(p.get("per_page"), "100");
  }
  assert.deepEqual(appelsTx.map((a) => a.url.searchParams.get("page")), ["1", "2"]);
});

test("charger : factures demandées au statut unpaid", async () => {
  const fetch = fauxFetch(normales);
  await charger({ cles: CLES, maintenant: MAINTENANT, fetch });
  const [a] = fetch.appels.filter((x) => x.url.pathname === "/v2/client_invoices");
  assert.equal(a.url.searchParams.get("filter[status]"), "unpaid");
});

test("charger : résumé chiffré et lignes triées (rouge, orange, reste)", async () => {
  const r = await charger({ cles: CLES, maintenant: MAINTENANT, fetch: fauxFetch(normales) });
  assert.equal(r.statut, "ok");
  assert.deepEqual(r.resume, {
    encaisseMoisCentimes: 200000,
    virements7j: 3,
    impayees: 3,
    rapprochees: 3,
    pied: "BP non lue",
  });
  assert.equal(r.elements.length, 9);
  assert.equal(r.elements[0].titre, "Martin Conseil — F-2026-00102");
  assert.equal(r.elements[1].titre, "Duo SAS — F-2026-00106");
});

const casErreur = [
  ["clé absente", {}, null, "Qonto : accès non configuré → Réglages"],
  ["401", CLES, { status: 401, corps: {} }, "Qonto : accès refusé → Réglages"],
  ["429", CLES, { status: 429, corps: {} }, "Qonto : trop de requêtes, réessaie dans une minute"],
  ["réseau coupé", CLES, new TypeError("fetch failed"), "Qonto : pas de connexion"],
];

for (const [nom, cles, reponse, message] of casErreur) {
  test(`charger : ${nom} → statut erreur lisible`, async () => {
    const fetch = fauxFetch(() => reponse);
    const r = await charger({ cles, maintenant: MAINTENANT, fetch });
    assert.deepEqual(r, { statut: "erreur", elements: [], erreur: message });
    if (!cles.qontoCle) assert.equal(fetch.appels.length, 0);
  });
}
