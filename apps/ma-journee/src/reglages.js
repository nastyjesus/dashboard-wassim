// Réglages : ce que la fenêtre peut voir et ce qu'elle peut enregistrer.
// Les secrets ne quittent jamais le processus principal : la fenêtre sait
// seulement s'ils sont renseignés.

/** Champs que l'écran Réglages a le droit d'enregistrer. */
export const CHAMPS = [
  "qontoIdentifiant", "qontoCle",
  "notion", "basePilotage", "baseSuivi",
  "clientId", "clientSecret",
];

export function etatReglages(cles) {
  const texte = (v) => (typeof v === "string" ? v : "");
  return {
    qontoIdentifiant: texte(cles.qontoIdentifiant),
    qontoCle: Boolean(cles.qontoCle),
    notion: Boolean(cles.notion),
    basePilotage: texte(cles.basePilotage),
    baseSuivi: texte(cles.baseSuivi),
    clientId: texte(cles.clientId),
    clientSecret: Boolean(cles.clientSecret),
    googleConnecte: Boolean(cles.googleRefresh),
  };
}

/** Garde les champs connus, texte non vide, sans espaces autour. Un champ vide = inchangé. */
export function nettoyerSaisie(saisie) {
  if (!saisie || typeof saisie !== "object") return {};
  const propre = {};
  for (const champ of CHAMPS) {
    const v = saisie[champ];
    if (typeof v === "string" && v.trim()) propre[champ] = v.trim();
  }
  return propre;
}
