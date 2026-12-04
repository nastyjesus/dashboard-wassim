// Orchestration : charge les sources avec le contexte commun (clés, heure,
// fetch, jeton Google), garde le cache à jour, et ne laisse jamais une source
// en panne bloquer les autres.

import { NOMS_SOURCES, NOM_AFFICHE } from "./noms.js";
import { messageErreur } from "./sources/erreurs.js";

export { NOMS_SOURCES };

export function creerJournee({ sources, coffre, cache, fetch, jetonGoogle, maintenant = () => new Date() }) {
  async function executer(nom, cles, instant) {
    let r;
    try {
      if (cles instanceof Error) throw cles;
      r = await sources[nom].charger({ cles, maintenant: instant, fetch, jetonGoogle });
    } catch (e) {
      // Coffre illisible : son propre message ; sinon message de la source.
      const message = cles instanceof Error ? e.message : messageErreur(NOM_AFFICHE[nom], e);
      r = { statut: "erreur", elements: [], erreur: message };
    }
    if (r.statut === "ok") {
      await cache.ecrire(nom, r, instant).catch(() => {});
      return { ...r, lu_a: instant.toISOString() };
    }
    return { ...r, cache: await cache.lire(nom).catch(() => null) };
  }

  async function clesOuErreur() {
    try {
      return await coffre.lire();
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    }
  }

  async function charger(nom) {
    if (!NOMS_SOURCES.includes(nom) || !sources[nom]) throw new Error(`source inconnue : ${nom}`);
    return executer(nom, await clesOuErreur(), maintenant());
  }

  async function chargerTout() {
    const cles = await clesOuErreur();
    const instant = maintenant();
    const noms = NOMS_SOURCES.filter((n) => sources[n]);
    const resultats = await Promise.all(noms.map((n) => executer(n, cles, instant)));
    return Object.fromEntries(noms.map((n, i) => [n, resultats[i]]));
  }

  return { charger, chargerTout };
}
