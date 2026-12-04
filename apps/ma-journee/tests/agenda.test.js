import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { charger, formaterEvenements } from "../src/sources/agenda.js";

const lire = (nom) => JSON.parse(readFileSync(new URL(`./fixtures/${nom}`, import.meta.url), "utf8"));
const jour = lire("google-agenda-jour.json");
const demain = lire("google-agenda-demain.json");

// 4 décembre 2026, 9 h à Paris.
const MAINTENANT = new Date("2026-12-04T08:00:00Z");

test("formaterEvenements : journée entière, heures de Paris, lieu, sans titre", () => {
  assert.deepEqual(formaterEvenements(jour.items).map((l) => [l.titre, l.detail]), [
    ["Anniversaire Léa", "Toute la journée"],
    ["BNI Bruz Envol", "07:00–08:30 · Bruz"],
    ["RDV Dupont Plomberie", "14:00–15:00 · 12 rue de Rennes, 35000 Rennes"],
    ["(sans titre)", "17:00–17:30"],
  ]);
});

test("formaterEvenements : un événement refusé n'apparaît pas", () => {
  assert.ok(!formaterEvenements(jour.items).some((l) => l.titre === "Webinaire refusé"));
});

test("formaterEvenements : lien Google et jour parisien", () => {
  const [, bni] = formaterEvenements(jour.items);
  assert.equal(bni.lien, "https://www.google.com/calendar/event?eid=ZXZ0LWJuaQ");
  assert.equal(bni.date, "2026-12-04");
  assert.equal(bni.alerte, undefined);
});

test("formaterEvenements : événement annulé ignoré, liste vide acceptée", () => {
  assert.deepEqual(formaterEvenements([{ ...jour.items[1], status: "cancelled" }]), []);
  assert.deepEqual(formaterEvenements(undefined), []);
});

// --- charger ---------------------------------------------------------------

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

const normales = (u) => ({
  status: 200,
  corps: u.searchParams.get("maxResults") === "1" ? demain : jour,
});
const jetonGoogle = async () => "jeton-test";

test("charger : bornes du jour de Paris, puis premier RDV de demain", async () => {
  const fetch = fauxFetch(normales);
  const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle });

  assert.equal(fetch.appels.length, 2);
  const [aujourdhui, lendemain] = fetch.appels.map((a) => a.url);
  assert.equal(aujourdhui.origin + aujourdhui.pathname,
    "https://www.googleapis.com/calendar/v3/calendars/primary/events");
  assert.equal(aujourdhui.searchParams.get("timeMin"), "2026-12-03T23:00:00.000Z");
  assert.equal(aujourdhui.searchParams.get("timeMax"), "2026-12-04T23:00:00.000Z");
  assert.equal(aujourdhui.searchParams.get("singleEvents"), "true");
  assert.equal(aujourdhui.searchParams.get("orderBy"), "startTime");
  assert.equal(lendemain.searchParams.get("timeMin"), "2026-12-04T23:00:00.000Z");
  assert.equal(lendemain.searchParams.get("timeMax"), "2026-12-05T23:00:00.000Z");
  for (const a of fetch.appels) assert.equal(a.options.headers.Authorization, "Bearer jeton-test");

  assert.equal(r.statut, "ok");
  assert.equal(r.elements.length, 4);
  assert.deepEqual(r.resume, { rdv: 4, pied: "Demain : 09:30 · Point client Martin" });
});

test("charger : rien demain", async () => {
  const fetch = fauxFetch((u) => ({ status: 200, corps: u.searchParams.get("maxResults") === "1" ? { items: [] } : jour }));
  const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle });
  assert.equal(r.resume.pied, "Demain : rien de prévu");
});

test("charger : demain commence par un événement à la journée", async () => {
  const fetch = fauxFetch((u) => ({
    status: 200,
    corps: u.searchParams.get("maxResults") === "1"
      ? { items: [{ summary: "Congés", start: { date: "2026-12-05" }, end: { date: "2026-12-06" } }] }
      : jour,
  }));
  const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle });
  assert.equal(r.resume.pied, "Demain : toute la journée · Congés");
});

const casErreur = [
  ["Google non connecté", undefined, null, "Agenda : accès non configuré → Réglages"],
  ["401", jetonGoogle, { status: 401, corps: {} }, "Agenda : accès refusé → Réglages"],
  ["réseau coupé", jetonGoogle, new TypeError("fetch failed"), "Agenda : pas de connexion"],
];

for (const [nom, jeton, reponse, message] of casErreur) {
  test(`charger : ${nom} → statut erreur lisible`, async () => {
    const fetch = fauxFetch(() => reponse);
    const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle: jeton });
    assert.deepEqual(r, { statut: "erreur", elements: [], erreur: message });
  });
}

test("charger : une erreur de jeton Google devient un message, pas une exception", async () => {
  const jetonCasse = async () => { throw new TypeError("fetch failed"); };
  const r = await charger({ maintenant: MAINTENANT, fetch: fauxFetch(normales), jetonGoogle: jetonCasse });
  assert.equal(r.erreur, "Agenda : pas de connexion");
});
