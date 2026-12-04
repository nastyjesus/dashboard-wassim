import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculerChallenge, genererPkce, construireUrlAutorisation, connecter, creerFournisseurJeton, PORTEES,
} from "../src/google-auth.js";
import { ReconnexionRequise, AccesManquant, messageErreur } from "../src/sources/erreurs.js";

test("PKCE : exemple officiel de la RFC 7636", () => {
  assert.equal(
    calculerChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("PKCE : vérificateur aléatoire de longueur valide", () => {
  const a = genererPkce();
  const b = genererPkce();
  assert.notEqual(a.verifier, b.verifier);
  assert.ok(a.verifier.length >= 43 && a.verifier.length <= 128);
  assert.match(a.verifier, /^[A-Za-z0-9\-_]+$/);
  assert.equal(a.challenge, calculerChallenge(a.verifier));
});

test("URL d'autorisation : portées en lecture seule, hors ligne, consentement, PKCE", () => {
  const u = new URL(construireUrlAutorisation({
    clientId: "client.apps.googleusercontent.com",
    redirectUri: "http://127.0.0.1:5000",
    challenge: "abc",
    state: "etat",
  }));
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const p = u.searchParams;
  assert.equal(p.get("client_id"), "client.apps.googleusercontent.com");
  assert.equal(p.get("redirect_uri"), "http://127.0.0.1:5000");
  assert.equal(p.get("response_type"), "code");
  assert.equal(p.get("scope"),
    "https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly");
  assert.equal(p.get("access_type"), "offline");
  assert.equal(p.get("prompt"), "consent");
  assert.equal(p.get("code_challenge"), "abc");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(p.get("state"), "etat");
  assert.deepEqual(PORTEES, [
    "https://www.googleapis.com/auth/calendar.readonly",
    "https://www.googleapis.com/auth/gmail.readonly",
  ]);
});

// --- connecter : vrai serveur local, navigateur et Google simulés ---------

function fauxCoffre(depart = {}) {
  let contenu = { ...depart };
  return {
    lire: async () => ({ ...contenu }),
    fusionner: async (partiel) => { contenu = { ...contenu, ...partiel }; },
    contenu: () => contenu,
  };
}

function fauxGoogleJeton(reponse) {
  const appels = [];
  const f = async (url, options) => {
    appels.push({ url, corps: new URLSearchParams(options.body), options });
    return { ok: reponse.status === 200, status: reponse.status, json: async () => reponse.corps };
  };
  f.appels = appels;
  return f;
}

/** Simule le navigateur : Google renvoie vers la redirection avec `parametres`. */
function navigateur(parametres) {
  return async (urlAutorisation) => {
    const u = new URL(urlAutorisation);
    const retour = new URL(u.searchParams.get("redirect_uri"));
    for (const [k, v] of Object.entries(parametres(u.searchParams))) retour.searchParams.set(k, v);
    const page = await globalThis.fetch(retour);
    navigateur.dernierePage = await page.text();
  };
}

const CLIENT = { clientId: "client.apps.googleusercontent.com", clientSecret: "secret-client" };

test("connecter : code reçu en local, échangé avec le vérificateur, jeton de rafraîchissement rangé", async () => {
  const coffre = fauxCoffre(CLIENT);
  const fetch = fauxGoogleJeton({ status: 200, corps: { access_token: "acces", expires_in: 3599, refresh_token: "rafraichir" } });
  let challengeEnvoye;
  await connecter({
    coffre, fetch,
    ouvrirNavigateur: navigateur((p) => { challengeEnvoye = p.get("code_challenge"); return { code: "code-123", state: p.get("state") }; }),
  });

  assert.equal(coffre.contenu().googleRefresh, "rafraichir");
  const [appel] = fetch.appels;
  assert.equal(appel.url, "https://oauth2.googleapis.com/token");
  assert.equal(appel.corps.get("grant_type"), "authorization_code");
  assert.equal(appel.corps.get("code"), "code-123");
  assert.equal(appel.corps.get("client_id"), CLIENT.clientId);
  assert.equal(appel.corps.get("client_secret"), CLIENT.clientSecret);
  assert.match(appel.corps.get("redirect_uri"), /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(calculerChallenge(appel.corps.get("code_verifier")), challengeEnvoye);
  assert.match(navigateur.dernierePage, /Connexion réussie/);
});

test("connecter : un état différent est rejeté (protection contre une redirection piégée)", async () => {
  const coffre = fauxCoffre(CLIENT);
  const fetch = fauxGoogleJeton({ status: 200, corps: {} });
  await assert.rejects(
    connecter({ coffre, fetch, ouvrirNavigateur: navigateur(() => ({ code: "x", state: "pas-le-bon" })) }),
    /état de connexion invalide/,
  );
  assert.equal(fetch.appels.length, 0);
  assert.equal(coffre.contenu().googleRefresh, undefined);
});

test("connecter : refus dans Google → erreur claire", async () => {
  await assert.rejects(
    connecter({
      coffre: fauxCoffre(CLIENT), fetch: fauxGoogleJeton({ status: 200, corps: {} }),
      ouvrirNavigateur: navigateur((p) => ({ error: "access_denied", state: p.get("state") })),
    }),
    /connexion refusée/,
  );
});

test("connecter : Google ne renvoie pas de jeton de rafraîchissement → erreur", async () => {
  await assert.rejects(
    connecter({
      coffre: fauxCoffre(CLIENT), fetch: fauxGoogleJeton({ status: 200, corps: { access_token: "a", expires_in: 3599 } }),
      ouvrirNavigateur: navigateur((p) => ({ code: "c", state: p.get("state") })),
    }),
    /pas de jeton de rafraîchissement/,
  );
});

test("connecter : identifiant client absent → AccesManquant, navigateur non ouvert", async () => {
  let ouvert = false;
  await assert.rejects(
    connecter({ coffre: fauxCoffre({}), fetch: fauxGoogleJeton({ status: 200, corps: {} }), ouvrirNavigateur: async () => { ouvert = true; } }),
    AccesManquant,
  );
  assert.equal(ouvert, false);
});

test("connecter : abandon au bout du délai", async () => {
  await assert.rejects(
    connecter({ coffre: fauxCoffre(CLIENT), fetch: fauxGoogleJeton({ status: 200, corps: {} }), ouvrirNavigateur: async () => {}, delaiMs: 50 }),
    /délai dépassé/,
  );
});

// --- jeton d'accès ------------------------------------------------------------

test("jetonGoogle : rafraîchit une fois puis réutilise le jeton tant qu'il est valide", async () => {
  const coffre = fauxCoffre({ ...CLIENT, googleRefresh: "rafraichir" });
  const fetch = fauxGoogleJeton({ status: 200, corps: { access_token: "acces-1", expires_in: 3599 } });
  let horloge = 1_000_000;
  const jetonGoogle = creerFournisseurJeton({ coffre, fetch, maintenant: () => horloge });

  assert.equal(await jetonGoogle(), "acces-1");
  assert.equal(await jetonGoogle(), "acces-1");
  assert.equal(fetch.appels.length, 1);
  const { corps } = fetch.appels[0];
  assert.equal(corps.get("grant_type"), "refresh_token");
  assert.equal(corps.get("refresh_token"), "rafraichir");

  horloge += 3_600_000; // une heure plus tard : expiré
  await jetonGoogle();
  assert.equal(fetch.appels.length, 2);
});

test("jetonGoogle : Google pas encore connecté → AccesManquant", async () => {
  const jetonGoogle = creerFournisseurJeton({ coffre: fauxCoffre(CLIENT), fetch: fauxGoogleJeton({ status: 200, corps: {} }) });
  await assert.rejects(jetonGoogle(), AccesManquant);
});

test("jetonGoogle : invalid_grant (accès révoqué ou expiré) → reconnexion demandée", async () => {
  const coffre = fauxCoffre({ ...CLIENT, googleRefresh: "perime" });
  const fetch = fauxGoogleJeton({ status: 400, corps: { error: "invalid_grant", error_description: "Token has been expired or revoked." } });
  const jetonGoogle = creerFournisseurJeton({ coffre, fetch });
  const e = await jetonGoogle().catch((x) => x);
  assert.ok(e instanceof ReconnexionRequise);
  assert.equal(messageErreur("Agenda", e), "Agenda : reconnecte Google → Réglages");
});
