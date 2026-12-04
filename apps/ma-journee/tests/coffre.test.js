import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { creerCoffre, CoffreIllisible, ChiffrementIndisponible } from "../src/coffre.js";

// Faux chiffrement : inverse les octets (assez pour vérifier que rien n'est en clair).
const fauxChiffrement = (disponible = true) => ({
  disponible: () => disponible,
  chiffrer: (texte) => Buffer.from(texte, "utf8").reverse(),
  dechiffrer: (octets) => Buffer.from(octets).reverse().toString("utf8"),
});

let dossier;
beforeEach(async () => {
  dossier = await mkdtemp(path.join(tmpdir(), "coffre-"));
});

test("lire : coffre absent → objet vide", async () => {
  const coffre = creerCoffre({ chemin: path.join(dossier, "cles.bin"), chiffrement: fauxChiffrement() });
  assert.deepEqual(await coffre.lire(), {});
});

test("écrire puis lire : aller-retour, et rien en clair sur le disque", async () => {
  const chemin = path.join(dossier, "cles.bin");
  const coffre = creerCoffre({ chemin, chiffrement: fauxChiffrement() });
  await coffre.ecrire({ qontoCle: "cle-tres-secrete", notion: "secret_notion" });

  assert.deepEqual(await coffre.lire(), { qontoCle: "cle-tres-secrete", notion: "secret_notion" });
  const brut = await readFile(chemin, "latin1");
  assert.ok(!brut.includes("cle-tres-secrete"));
  assert.ok(!brut.includes("secret_notion"));
});

test("fusionner : ajoute sans effacer, et une valeur vide retire la clé", async () => {
  const coffre = creerCoffre({ chemin: path.join(dossier, "cles.bin"), chiffrement: fauxChiffrement() });
  await coffre.ecrire({ notion: "a", qontoCle: "b" });
  await coffre.fusionner({ googleRefresh: "r", qontoCle: "" });
  assert.deepEqual(await coffre.lire(), { notion: "a", googleRefresh: "r" });
});

test("chiffrement Windows indisponible : refus d'écrire, aucun fichier en clair", async () => {
  const coffre = creerCoffre({ chemin: path.join(dossier, "cles.bin"), chiffrement: fauxChiffrement(false) });
  await assert.rejects(coffre.ecrire({ notion: "a" }), ChiffrementIndisponible);
  assert.deepEqual(await readdir(dossier), []);
});

test("coffre abîmé : erreur explicite", async () => {
  const chemin = path.join(dossier, "cles.bin");
  await writeFile(chemin, Buffer.from("n'importe quoi"));
  const coffre = creerCoffre({ chemin, chiffrement: fauxChiffrement() });
  await assert.rejects(coffre.lire(), CoffreIllisible);
});

test("écriture atomique : pas de fichier temporaire qui traîne", async () => {
  const coffre = creerCoffre({ chemin: path.join(dossier, "cles.bin"), chiffrement: fauxChiffrement() });
  await coffre.ecrire({ notion: "a" });
  assert.deepEqual(await readdir(dossier), ["cles.bin"]);
});
