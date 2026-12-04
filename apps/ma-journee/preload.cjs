// Pont minimal entre la fenêtre (isolée, sans Node) et le processus principal.
// Aucune clé ne transite par ici : la fenêtre ne reçoit que des données à
// afficher et l'état « renseigné / non renseigné » des réglages.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("journee", {
  chargerTout: () => ipcRenderer.invoke("journee:chargerTout"),
  charger: (nom) => ipcRenderer.invoke("journee:charger", nom),
  ouvrir: (url) => ipcRenderer.invoke("journee:ouvrir", url),
  ouvrirCockpit: () => ipcRenderer.invoke("journee:ouvrirCockpit"),
  infos: () => ipcRenderer.invoke("journee:infos"),
  reglages: {
    lire: () => ipcRenderer.invoke("reglages:lire"),
    enregistrer: (saisie) => ipcRenderer.invoke("reglages:enregistrer", saisie),
    connecterGoogle: () => ipcRenderer.invoke("reglages:connecterGoogle"),
    tester: (nom) => ipcRenderer.invoke("reglages:tester", nom),
    demarrage: (actif) => ipcRenderer.invoke("reglages:demarrage", actif),
  },
});
