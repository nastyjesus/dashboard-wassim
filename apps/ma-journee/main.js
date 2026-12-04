// Processus principal de « Ma journée ».
// Seul endroit qui, plus tard, parlera aux API. La fenêtre n'a accès ni à Node
// ni aux clés : contextIsolation + sandbox, pas de nodeIntegration.
import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dossier = path.dirname(fileURLToPath(import.meta.url));

function creerFenetre() {
  const fenetre = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: "Ma journée",
    backgroundColor: "#f7f5f0",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  fenetre.removeMenu();
  fenetre.loadFile(path.join(dossier, "ui", "index.html"));
}

app.whenReady().then(() => {
  creerFenetre();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
