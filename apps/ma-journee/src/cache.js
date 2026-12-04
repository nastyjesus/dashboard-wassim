// Cache des dernières données réussies de chaque source (un fichier JSON par
// source dans le dossier de données de l'appli). Affiché quand une source
// échoue, avec l'heure de lecture.

import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import path from "node:path";
import { NOMS_SOURCES } from "./noms.js";

export function creerCache({ dossier }) {
  const fichier = (nom) => {
    if (!NOMS_SOURCES.includes(nom)) throw new Error(`source inconnue : ${nom}`);
    return path.join(dossier, `cache-${nom}.json`);
  };

  async function lire(nom) {
    try {
      return JSON.parse(await readFile(fichier(nom), "utf8"));
    } catch (e) {
      if (e.code === "ENOENT" || e instanceof SyntaxError) return null;
      throw e;
    }
  }

  async function ecrire(nom, resultat, instant) {
    const chemin = fichier(nom);
    const contenu = { elements: resultat.elements, resume: resultat.resume, lu_a: instant.toISOString() };
    await mkdir(dossier, { recursive: true });
    await writeFile(`${chemin}.tmp`, JSON.stringify(contenu));
    await rename(`${chemin}.tmp`, chemin);
  }

  return { lire, ecrire };
}
