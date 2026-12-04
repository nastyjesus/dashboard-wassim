// Coffre des clés d'accès : un fichier chiffré par Windows (safeStorage / DPAPI).
// Rien n'est jamais écrit en clair : si le chiffrement est indisponible, on
// refuse d'enregistrer. Le chiffrement est injecté pour être testable sans
// Electron (voir main.js pour l'adaptateur safeStorage).

import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";

export class ChiffrementIndisponible extends Error {
  constructor() {
    super("Chiffrement Windows indisponible : clés non enregistrées");
  }
}

export class CoffreIllisible extends Error {
  constructor() {
    super("Coffre des clés illisible : réenregistre tes accès dans Réglages");
  }
}

/**
 * @param {{ chemin: string, chiffrement: {
 *   disponible(): boolean, chiffrer(texte: string): Buffer, dechiffrer(octets: Buffer): string } }} options
 */
export function creerCoffre({ chemin, chiffrement }) {
  async function lire() {
    let octets;
    try {
      octets = await readFile(chemin);
    } catch (e) {
      if (e.code === "ENOENT") return {};
      throw e;
    }
    try {
      const contenu = JSON.parse(chiffrement.dechiffrer(octets));
      if (!contenu || typeof contenu !== "object" || Array.isArray(contenu)) throw new Error("format");
      return contenu;
    } catch {
      throw new CoffreIllisible();
    }
  }

  async function ecrire(cles) {
    if (!chiffrement.disponible()) throw new ChiffrementIndisponible();
    const octets = chiffrement.chiffrer(JSON.stringify(cles));
    await mkdir(path.dirname(chemin), { recursive: true });
    const temporaire = `${chemin}.tmp`;
    await writeFile(temporaire, octets);
    await rename(temporaire, chemin);
  }

  /** Ajoute ou remplace des clés ; une valeur vide (« » ou null) retire la clé. */
  async function fusionner(partiel) {
    const cles = await lire();
    for (const [k, v] of Object.entries(partiel)) {
      if (v === "" || v === null || v === undefined) delete cles[k];
      else cles[k] = v;
    }
    await ecrire(cles);
  }

  return { lire, ecrire, fusionner };
}
