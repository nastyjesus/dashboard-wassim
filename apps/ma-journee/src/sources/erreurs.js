// Outils communs aux sources : appel HTTP JSON et traduction des erreurs en
// messages lisibles. Une source ne laisse jamais sortir d'exception : elle
// renvoie { statut: "erreur", elements: [], erreur: "<message>" }.

export class ErreurHttp extends Error {
  constructor(status, corps) {
    super(`HTTP ${status}`);
    this.status = status;
    this.corps = corps;
  }
}

export class AccesManquant extends Error {
  constructor() {
    super("accès non configuré");
  }
}

/** Google a révoqué ou laissé expirer l'accès : il faut se reconnecter. */
export class ReconnexionRequise extends Error {
  constructor() {
    super("reconnexion Google requise");
  }
}

/** Appelle `url` et renvoie le JSON ; lève ErreurHttp si le statut n'est pas 2xx. */
export async function demanderJson(fetch, url, options = {}) {
  const reponse = await fetch(url, options);
  let corps = null;
  try {
    corps = await reponse.json();
  } catch {
    corps = null;
  }
  if (!reponse.ok) throw new ErreurHttp(reponse.status, corps);
  return corps;
}

/**
 * Message affiché dans le bloc. `messages` permet à une source de préciser un
 * statut (ex. Notion 404 = base non partagée).
 */
export function messageErreur(nomSource, e, messages = {}) {
  if (e instanceof AccesManquant) return `${nomSource} : accès non configuré → Réglages`;
  if (e instanceof ReconnexionRequise) return `${nomSource} : reconnecte Google → Réglages`;
  if (e instanceof ErreurHttp) {
    if (messages[e.status]) return `${nomSource} : ${messages[e.status]}`;
    if (e.status === 401 || e.status === 403) return `${nomSource} : accès refusé → Réglages`;
    if (e.status === 429) return `${nomSource} : trop de requêtes, réessaie dans une minute`;
    return `${nomSource} : erreur du service (${e.status})`;
  }
  if (e instanceof TypeError) return `${nomSource} : pas de connexion`;
  return `${nomSource} : erreur inattendue (${e?.message ?? e})`;
}

export function resultatErreur(nomSource, e, messages) {
  return { statut: "erreur", elements: [], erreur: messageErreur(nomSource, e, messages) };
}

const RANG_ALERTE = { rouge: 0, orange: 1 };

/** Tri commun des lignes : rouge, orange, puis le reste ; ensuite par date, puis titre. */
export function trierLignes(lignes) {
  return [...lignes].sort((a, b) =>
    (RANG_ALERTE[a.alerte] ?? 2) - (RANG_ALERTE[b.alerte] ?? 2)
    || (a.date ?? "9999").localeCompare(b.date ?? "9999")
    || a.titre.localeCompare(b.titre, "fr"),
  );
}
