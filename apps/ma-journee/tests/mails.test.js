import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { charger, formaterMail, decoderEntete, nomExpediteur, depuis } from "../src/sources/mails.js";

const lire = (nom) => JSON.parse(readFileSync(new URL(`./fixtures/${nom}`, import.meta.url), "utf8"));
const liste = lire("gmail-liste.json");
const messages = lire("gmail-messages.json");

// 4 décembre 2026, 9 h à Paris.
const MAINTENANT = new Date("2026-12-04T08:00:00Z");

test("decoderEntete : base64, quoted-printable latin-1, mots encodés accolés, texte brut", () => {
  assert.equal(decoderEntete("=?UTF-8?B?UsOpdW5pb24gQk5JIGRlIHZlbmRyZWRp?="), "Réunion BNI de vendredi");
  assert.equal(decoderEntete("=?iso-8859-1?Q?Facture_d=E9cembre?="), "Facture décembre");
  assert.equal(decoderEntete("=?UTF-8?Q?Bonjour_?= =?UTF-8?Q?=C3=A0_toi?="), "Bonjour à toi");
  assert.equal(decoderEntete("Re: Devis déjà décodé"), "Re: Devis déjà décodé");
  assert.equal(decoderEntete(undefined), "");
});

test("nomExpediteur : nom si présent, sinon l'adresse", () => {
  assert.equal(nomExpediteur("\"Jean Dupont\" <jean@example.com>"), "Jean Dupont");
  assert.equal(nomExpediteur("Jean Dupont <jean@example.com>"), "Jean Dupont");
  assert.equal(nomExpediteur("=?UTF-8?Q?=C3=89lodie_Lef=C3=A8vre?= <e@example.com>"), "Élodie Lefèvre");
  assert.equal(nomExpediteur("<sans-nom@example.com>"), "sans-nom@example.com");
  assert.equal(nomExpediteur("factures@example.com"), "factures@example.com");
  assert.equal(nomExpediteur(""), "(expéditeur inconnu)");
});

test("depuis : minutes, heures, hier, jours", () => {
  assert.equal(depuis(new Date("2026-12-04T07:59:40Z"), MAINTENANT), "à l'instant");
  assert.equal(depuis(new Date("2026-12-04T07:55:00Z"), MAINTENANT), "il y a 5 min");
  assert.equal(depuis(new Date("2026-12-04T05:00:00Z"), MAINTENANT), "il y a 3 h");
  assert.equal(depuis(new Date("2026-12-03T10:00:00Z"), MAINTENANT), "hier");
  assert.equal(depuis(new Date("2026-12-01T10:00:00Z"), MAINTENANT), "il y a 3 j");
});

test("formaterMail : expéditeur, objet, ancienneté, lien vers le fil", () => {
  assert.deepEqual(formaterMail(messages.m1, MAINTENANT), {
    titre: "Jean Dupont",
    detail: "Devis pour le site · il y a 5 min",
    date: "2026-12-04",
    lien: "https://mail.google.com/mail/u/0/#inbox/t1",
  });
  assert.equal(formaterMail(messages.m4, MAINTENANT).detail, "(sans objet) · il y a 3 j");
});

// --- charger ---------------------------------------------------------------

function fauxFetch(reponses) {
  const appels = [];
  let enCours = 0;
  const f = async (url, options) => {
    const u = new URL(url);
    appels.push({ url: u, options });
    enCours++;
    f.maxSimultanes = Math.max(f.maxSimultanes, enCours);
    await new Promise((r) => setTimeout(r, 1));
    enCours--;
    const r = reponses(u);
    if (r instanceof Error) throw r;
    return { ok: r.status === 200, status: r.status, json: async () => r.corps };
  };
  f.appels = appels;
  f.maxSimultanes = 0;
  return f;
}

const normales = (u) => {
  const m = u.pathname.match(/\/messages\/(\w+)$/);
  return { status: 200, corps: m ? messages[m[1]] : liste };
};
const jetonGoogle = async () => "jeton-test";

test("charger : requête des non lus, puis lecture des messages un par un", async () => {
  const fetch = fauxFetch(normales);
  const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle });

  const [appelListe, ...appelsMessages] = fetch.appels;
  assert.equal(appelListe.url.origin + appelListe.url.pathname, "https://gmail.googleapis.com/gmail/v1/users/me/messages");
  assert.equal(appelListe.url.searchParams.get("q"), "in:inbox is:unread category:primary newer_than:3d");
  assert.equal(appelListe.url.searchParams.get("maxResults"), "10");

  assert.equal(appelsMessages.length, 4);
  for (const a of appelsMessages) {
    assert.equal(a.url.searchParams.get("format"), "metadata");
    assert.deepEqual(a.url.searchParams.getAll("metadataHeaders"), ["From", "Subject", "Date"]);
  }
  for (const a of fetch.appels) assert.equal(a.options.headers.Authorization, "Bearer jeton-test");
  assert.equal(fetch.maxSimultanes, 1, "jamais deux appels en même temps");

  assert.equal(r.statut, "ok");
  assert.deepEqual(r.elements.map((l) => l.titre), [
    "Jean Dupont", "Élodie Lefèvre", "factures@fournisseur.example", "sans-nom@example.com",
  ]);
  assert.deepEqual(r.resume, { estimation: 23, pied: "environ 23 non lus sur 3 jours" });
});

test("charger : boîte vide → aucune lecture de message", async () => {
  const fetch = fauxFetch(() => ({ status: 200, corps: { resultSizeEstimate: 0 } }));
  const r = await charger({ maintenant: MAINTENANT, fetch, jetonGoogle });
  assert.equal(fetch.appels.length, 1);
  assert.deepEqual(r, { statut: "ok", elements: [], resume: { estimation: 0, pied: "aucun non lu sur 3 jours" } });
});

const casErreur = [
  ["Google non connecté", undefined, null, "Mails : accès non configuré → Réglages"],
  ["401", jetonGoogle, { status: 401, corps: {} }, "Mails : accès refusé → Réglages"],
  ["429", jetonGoogle, { status: 429, corps: {} }, "Mails : trop de requêtes, réessaie dans une minute"],
  ["réseau coupé", jetonGoogle, new TypeError("fetch failed"), "Mails : pas de connexion"],
];

for (const [nom, jeton, reponse, message] of casErreur) {
  test(`charger : ${nom} → statut erreur lisible`, async () => {
    const r = await charger({ maintenant: MAINTENANT, fetch: fauxFetch(() => reponse), jetonGoogle: jeton });
    assert.deepEqual(r, { statut: "erreur", elements: [], erreur: message });
  });
}
