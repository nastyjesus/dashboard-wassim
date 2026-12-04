// Processus principal de « Ma journée ».
// Seul endroit qui parle aux API et touche aux clés. La fenêtre n'a accès ni à
// Node ni aux clés : contextIsolation + sandbox, pont minimal dans preload.cjs.
import { app, BrowserWindow, ipcMain, shell, safeStorage } from "electron";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { creerCoffre } from "./src/coffre.js";
import { creerCache } from "./src/cache.js";
import { creerJournee, NOMS_SOURCES } from "./src/journee.js";
import { connecter, creerFournisseurJeton } from "./src/google-auth.js";
import { urlAutorisee } from "./src/liens.js";
import { etatReglages, nettoyerSaisie } from "./src/reglages.js";
import * as agenda from "./src/sources/agenda.js";
import * as mails from "./src/sources/mails.js";
import * as argent from "./src/sources/argent.js";
import * as relances from "./src/sources/relances.js";
import { creerFetchDemo, creerCoffreDemo, MAINTENANT_DEMO } from "./src/demo.js";

const dossier = path.dirname(fileURLToPath(import.meta.url));
const DOSSIER_UI = pathToFileURL(path.join(dossier, "ui")).href;
const URL_COCKPIT = "https://nastyjesus.github.io/dashboard-wassim/cockpit.html";
const DOMAINES_EN_PLUS = ["nastyjesus.github.io"];

// --demo : fausses données, heure figée. --capture=<fichier.png> : capture puis quitte.
const DEMO = process.argv.includes("--demo");
const CAPTURE = process.argv.find((a) => a.startsWith("--capture="))?.slice("--capture=".length);
const autorise = (url) => urlAutorisee(url, DOMAINES_EN_PLUS);

let fenetre = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!fenetre) return;
    if (fenetre.isMinimized()) fenetre.restore();
    fenetre.focus();
  });
  app.whenReady().then(demarrer);
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

function demarrer() {
  const donnees = DEMO ? path.join(tmpdir(), "ma-journee-demo") : app.getPath("userData");
  const fetch = DEMO ? creerFetchDemo(path.join(dossier, "tests", "fixtures")) : globalThis.fetch;
  const coffre = DEMO ? creerCoffreDemo() : creerCoffre({
    chemin: path.join(donnees, "cles.bin"),
    chiffrement: {
      disponible: () => safeStorage.isEncryptionAvailable(),
      chiffrer: (texte) => safeStorage.encryptString(texte),
      dechiffrer: (octets) => safeStorage.decryptString(octets),
    },
  });
  const jetonGoogle = DEMO ? Object.assign(async () => "demo", { oublier() {} }) : creerFournisseurJeton({ coffre, fetch });
  const journee = creerJournee({
    sources: { agenda, mails, argent, relances },
    coffre,
    cache: creerCache({ dossier: donnees }),
    fetch,
    jetonGoogle,
    ...(DEMO ? { maintenant: () => MAINTENANT_DEMO } : {}),
  });

  enregistrerIpc({ coffre, journee, jetonGoogle });
  creerFenetre();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
  });
}

/** N'accepte que les appels venant des pages de l'appli elle-même. */
function depuisAppli(evenement) {
  const url = evenement.senderFrame?.url ?? "";
  return url.startsWith(`${DOSSIER_UI}/`);
}

function gerer(canal, traitement) {
  ipcMain.handle(canal, async (evenement, ...args) => {
    if (!depuisAppli(evenement)) throw new Error("appel refusé");
    return traitement(...args);
  });
}

const resultat = async (action) => {
  try {
    await action();
    return { ok: true };
  } catch (e) {
    return { ok: false, erreur: e?.message ?? String(e) };
  }
};

function enregistrerIpc({ coffre, journee, jetonGoogle }) {
  gerer("journee:chargerTout", () => journee.chargerTout());
  gerer("journee:charger", (nom) => journee.charger(String(nom)));
  gerer("journee:ouvrir", async (url) => {
    if (!autorise(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  gerer("journee:ouvrirCockpit", () => shell.openExternal(URL_COCKPIT));
  gerer("journee:infos", () => ({ demo: DEMO, maintenant: (DEMO ? MAINTENANT_DEMO : new Date()).toISOString() }));

  gerer("reglages:lire", async () => {
    const demarrage = app.getLoginItemSettings().openAtLogin;
    try {
      return { ...etatReglages(await coffre.lire()), demarrage };
    } catch (e) {
      return { ...etatReglages({}), demarrage, erreur: e.message };
    }
  });

  gerer("reglages:enregistrer", (saisie) => resultat(async () => {
    const propre = nettoyerSaisie(saisie);
    const actuelles = await coffre.lire().catch(() => ({}));
    const clientChange = (propre.clientId && propre.clientId !== actuelles.clientId)
      || (propre.clientSecret && propre.clientSecret !== actuelles.clientSecret);
    // Nouveau client Google : l'ancien jeton de rafraîchissement ne vaut plus rien.
    await coffre.fusionner(clientChange ? { ...propre, googleRefresh: "" } : propre);
    jetonGoogle.oublier();
  }));

  gerer("reglages:connecterGoogle", () => resultat(async () => {
    if (DEMO) throw new Error("Indisponible en mode démo");
    await connecter({
      coffre,
      fetch: globalThis.fetch,
      ouvrirNavigateur: (url) => shell.openExternal(url),
    });
    jetonGoogle.oublier();
  }));

  gerer("reglages:tester", async (nom) => {
    if (!NOMS_SOURCES.includes(nom)) return { ok: false, message: "source inconnue" };
    const r = await journee.charger(nom);
    return r.statut === "ok" ? { ok: true, message: "OK" } : { ok: false, message: r.erreur };
  });

  gerer("reglages:demarrage", (actif) => {
    if (DEMO) return false; // la démo ne touche pas au démarrage de Windows
    app.setLoginItemSettings({ openAtLogin: Boolean(actif) });
    return app.getLoginItemSettings().openAtLogin;
  });
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: DEMO ? "Ma journée (démo)" : "Ma journée",
    backgroundColor: "#f7f5f0",
    webPreferences: {
      preload: path.join(dossier, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  fenetre.removeMenu();

  // La fenêtre ne navigue jamais ailleurs ; un lien autorisé part dans le navigateur.
  fenetre.webContents.on("will-navigate", (evenement) => evenement.preventDefault());
  fenetre.webContents.setWindowOpenHandler(({ url }) => {
    if (autorise(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // --reglages : ouvre directement l'écran Réglages (utile pour une capture).
  fenetre.loadFile(path.join(dossier, "ui", "index.html"), process.argv.includes("--reglages") ? { hash: "reglages" } : {});
  if (CAPTURE) {
    fenetre.webContents.once("did-finish-load", () => setTimeout(async () => {
      const image = await fenetre.webContents.capturePage();
      await writeFile(CAPTURE, image.toPNG());
      app.quit();
    }, 2500));
  }
  fenetre.on("closed", () => { fenetre = null; });
}
