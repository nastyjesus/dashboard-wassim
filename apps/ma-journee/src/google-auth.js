// Connexion Google « application de bureau » : OAuth 2.0 avec PKCE et retour
// sur un port local 127.0.0.1 choisi au hasard. Portées en lecture seule.
// Le jeton de rafraîchissement est rangé dans le coffre chiffré ; le jeton
// d'accès reste en mémoire et est renouvelé à l'expiration.

import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { demanderJson, ErreurHttp, AccesManquant, ReconnexionRequise } from "./sources/erreurs.js";

export const PORTEES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
];
const URL_AUTORISATION = "https://accounts.google.com/o/oauth2/v2/auth";
const URL_JETON = "https://oauth2.googleapis.com/token";
const DELAI_CONNEXION_MS = 5 * 60 * 1000;
const MARGE_EXPIRATION_MS = 60 * 1000;

const base64url = (octets) => Buffer.from(octets).toString("base64url");

export function calculerChallenge(verifier) {
  return base64url(createHash("sha256").update(verifier).digest());
}

export function genererPkce() {
  const verifier = base64url(randomBytes(32)); // 43 caractères
  return { verifier, challenge: calculerChallenge(verifier) };
}

export function construireUrlAutorisation({ clientId, redirectUri, challenge, state }) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: PORTEES.join(" "),
    access_type: "offline",
    prompt: "consent",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });
  return `${URL_AUTORISATION}?${p}`;
}

const PAGE = (titre, texte) => `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>${titre}</title>`
  + `<body style="font-family:system-ui;padding:3rem"><h1>${titre}</h1><p>${texte}</p></body></html>`;

/**
 * Lance la connexion : ouvre le navigateur sur Google, attend le retour en
 * local, échange le code et range le jeton de rafraîchissement dans le coffre.
 */
export async function connecter({ coffre, fetch, ouvrirNavigateur, delaiMs = DELAI_CONNEXION_MS }) {
  const { clientId, clientSecret } = await coffre.lire();
  if (!clientId || !clientSecret) throw new AccesManquant();

  const { verifier, challenge } = genererPkce();
  const state = base64url(randomBytes(16));
  const serveur = createServer();
  await new Promise((ok, ko) => {
    serveur.once("error", ko);
    serveur.listen(0, "127.0.0.1", ok);
  });
  const redirectUri = `http://127.0.0.1:${serveur.address().port}`;

  let minuterie;
  try {
    const retour = new Promise((ok, ko) => {
      minuterie = setTimeout(() => ko(new Error("Google : délai dépassé, recommence la connexion")), delaiMs);
      serveur.on("request", (req, res) => {
        const u = new URL(req.url, redirectUri);
        if (u.pathname !== "/") {
          res.writeHead(404).end();
          return;
        }
        const repondre = (statut, titre, texte) => {
          res.writeHead(statut, { "Content-Type": "text/html; charset=utf-8" }).end(PAGE(titre, texte));
        };
        if (u.searchParams.get("state") !== state) {
          repondre(400, "Connexion refusée", "Réponse inattendue. Recommence depuis l'appli.");
          ko(new Error("Google : état de connexion invalide, recommence"));
        } else if (u.searchParams.get("error")) {
          repondre(200, "Connexion annulée", "Tu peux fermer cet onglet.");
          ko(new Error("Google : connexion refusée"));
        } else if (u.searchParams.get("code")) {
          repondre(200, "Connexion réussie", "Tu peux fermer cet onglet et revenir à Ma journée.");
          ok(u.searchParams.get("code"));
        } else {
          repondre(400, "Connexion refusée", "Réponse incomplète. Recommence depuis l'appli.");
          ko(new Error("Google : réponse incomplète, recommence"));
        }
      });
    });
    retour.catch(() => {}); // évite un rejet non suivi pendant l'ouverture du navigateur

    await ouvrirNavigateur(construireUrlAutorisation({ clientId, redirectUri, challenge, state }));
    const code = await retour;

    const jetons = await demanderJson(fetch, URL_JETON, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }).toString(),
    });
    if (!jetons?.refresh_token) {
      throw new Error("Google : pas de jeton de rafraîchissement reçu, recommence la connexion");
    }
    await coffre.fusionner({ googleRefresh: jetons.refresh_token });
  } finally {
    clearTimeout(minuterie);
    serveur.close();
  }
}

/**
 * Renvoie `jetonGoogle()`, à passer aux sources Agenda et Mails. Un seul
 * rafraîchissement à la fois, même si les deux blocs le demandent ensemble.
 */
export function creerFournisseurJeton({ coffre, fetch, maintenant = Date.now }) {
  let cache = null;
  let enCours = null;

  async function rafraichir() {
    const { clientId, clientSecret, googleRefresh } = await coffre.lire();
    if (!clientId || !clientSecret || !googleRefresh) throw new AccesManquant();
    try {
      const r = await demanderJson(fetch, URL_JETON, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: googleRefresh,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
      });
      cache = { jeton: r.access_token, expire: maintenant() + (r.expires_in ?? 0) * 1000 };
      return cache.jeton;
    } catch (e) {
      if (e instanceof ErreurHttp && e.corps?.error === "invalid_grant") throw new ReconnexionRequise();
      throw e;
    }
  }

  async function jetonGoogle() {
    if (cache && maintenant() < cache.expire - MARGE_EXPIRATION_MS) return cache.jeton;
    enCours ??= rafraichir().finally(() => { enCours = null; });
    return enCours;
  }
  jetonGoogle.oublier = () => { cache = null; };
  return jetonGoogle;
}
