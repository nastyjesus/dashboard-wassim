// Utilitaires de dates, toujours raisonnés en jours calendaires de Paris.
// Un « jour » est une chaîne "AAAA-MM-JJ". Un « instant » est un objet Date.

const FUSEAU = "Europe/Paris";
const MS_JOUR = 86_400_000;
const RE_JOUR = /^(\d{4})-(\d{2})-(\d{2})/;

const formatJour = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit",
});

const formatComplet = new Intl.DateTimeFormat("en-US", {
  timeZone: FUSEAU, hourCycle: "h23",
  year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", second: "numeric",
});

/** Jour parisien ("AAAA-MM-JJ") d'un instant. */
export function jourParis(instant) {
  return formatJour.format(instant);
}

/** Décalage de Paris par rapport à UTC, en ms, à un instant donné. */
function decalageParis(ms) {
  const p = Object.fromEntries(
    formatComplet.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]),
  );
  const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return local - Math.floor(ms / 1000) * 1000;
}

/** Instant UTC (ms) de minuit à Paris pour un jour "AAAA-MM-JJ". */
function minuitParis(jour) {
  const [a, m, j] = decomposer(jour);
  const minuitUtc = Date.UTC(a, m - 1, j);
  let ms = minuitUtc - decalageParis(minuitUtc);
  // Recalage si le décalage change entre la supposition et le résultat.
  ms = minuitUtc - decalageParis(ms);
  return ms;
}

/**
 * Bornes du jour parisien contenant `instant`, pour une requête d'API :
 * `debut` inclus, `fin` exclue (= minuit du lendemain). ISO UTC.
 */
export function debutEtFinJourParis(instant) {
  const jour = jourParis(instant);
  const lendemain = decaler(jour, 1);
  return {
    debut: new Date(minuitParis(jour)).toISOString(),
    fin: new Date(minuitParis(lendemain)).toISOString(),
  };
}

/**
 * Ajoute `n` mois à un jour. Si le jour n'existe pas dans le mois d'arrivée,
 * prend le dernier jour de ce mois (31/01 + 1 mois → 28/02 ou 29/02).
 * Accepte une date Notion avec heure : seul le jour compte.
 */
export function ajouterMois(jour, n) {
  if (!Number.isInteger(n)) throw new Error(`nombre de mois invalide : ${n}`);
  const [a, m, j] = decomposer(jour);
  const indexMois = a * 12 + (m - 1) + n;
  const annee = Math.floor(indexMois / 12);
  const mois = indexMois - annee * 12; // 0 à 11
  const dernierJour = new Date(Date.UTC(annee, mois + 1, 0)).getUTCDate();
  return formater(annee, mois + 1, Math.min(j, dernierJour));
}

/** Nombre de jours calendaires de `a` à `b` (b − a). Jours ou instants. */
export function joursEntre(a, b) {
  return Math.round((enUtc(b) - enUtc(a)) / MS_JOUR);
}

// --- interne ---------------------------------------------------------------

function decomposer(jour) {
  const r = typeof jour === "string" ? RE_JOUR.exec(jour) : null;
  if (!r) throw new Error(`date invalide : ${jour}`);
  const [a, m, j] = [+r[1], +r[2], +r[3]];
  const d = new Date(Date.UTC(a, m - 1, j));
  if (d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) {
    throw new Error(`date invalide : ${jour}`);
  }
  return [a, m, j];
}

function enUtc(valeur) {
  const jour = valeur instanceof Date ? jourParis(valeur) : valeur;
  const [a, m, j] = decomposer(jour);
  return Date.UTC(a, m - 1, j);
}

function decaler(jour, nbJours) {
  const d = new Date(enUtc(jour) + nbJours * MS_JOUR);
  return formater(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function formater(a, m, j) {
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
}
