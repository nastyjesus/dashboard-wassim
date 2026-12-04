// Mode démo (`npm run demo`) : l'appli tourne sur les fausses réponses des
// tests, sans réseau, sans les vraies clés, avec l'heure figée au
// 4 décembre 2026, 9 h. Sert aux captures d'écran et à essayer l'interface.

import { readFileSync } from "node:fs";
import path from "node:path";

export const MAINTENANT_DEMO = new Date("2026-12-04T08:00:00Z");

export const CLES_DEMO = {
  qontoIdentifiant: "demo", qontoCle: "demo", notion: "demo",
  clientId: "demo", clientSecret: "demo", googleRefresh: "demo",
};

export function creerFetchDemo(dossierFixtures) {
  const lire = (nom) => JSON.parse(readFileSync(path.join(dossierFixtures, nom), "utf8"));
  const repondre = (corps, status = 200) => ({ ok: status === 200, status, json: async () => corps });

  return async (url, options = {}) => {
    const u = new URL(url);
    if (u.hostname === "api.notion.com") {
      if (u.pathname.includes("17e24372")) return repondre(lire("notion-suivi.json"));
      const corps = options.body ? JSON.parse(options.body) : {};
      return repondre(lire(corps.start_cursor ? "notion-pilotage-2.json" : "notion-pilotage-1.json"));
    }
    if (u.hostname === "thirdparty.qonto.com") {
      if (u.pathname === "/v2/organization") return repondre(lire("qonto-organisation.json"));
      if (u.pathname === "/v2/client_invoices") return repondre(lire("qonto-factures.json"));
      if (u.pathname === "/v2/transactions") {
        return repondre(lire(u.searchParams.get("page") === "2" ? "qonto-transactions-2.json" : "qonto-transactions-1.json"));
      }
    }
    if (u.hostname === "www.googleapis.com") {
      return repondre(lire(u.searchParams.get("maxResults") === "1" ? "google-agenda-demain.json" : "google-agenda-jour.json"));
    }
    if (u.hostname === "gmail.googleapis.com") {
      const m = u.pathname.match(/\/messages\/(\w+)$/);
      return repondre(m ? lire("gmail-messages.json")[m[1]] : lire("gmail-liste.json"));
    }
    return repondre({ error: "inconnu en démo" }, 404);
  };
}

export function creerCoffreDemo() {
  let cles = { ...CLES_DEMO };
  return {
    lire: async () => ({ ...cles }),
    ecrire: async (c) => { cles = { ...c }; },
    fusionner: async (p) => { cles = { ...cles, ...p }; },
  };
}
