// Source « Relances » : bases Notion « 🎯 Pilotage 26/27 » et « 💰 Suivi contrats ».
// Champs, valeurs et décisions : voir apps/ma-journee/README.md (« Bases Notion »).

import { jourParis, ajouterMois, joursEntre } from "../dates.js";
import { demanderJson, resultatErreur, trierLignes, AccesManquant } from "./erreurs.js";

export const BASE_PILOTAGE = "4a170125-7479-407f-9d8f-115c43540d78";
export const BASE_SUIVI = "17e24372-0b92-4959-9dbe-37793a7b9b45";

const API = "https://api.notion.com/v1";
const VERSION_NOTION = "2022-06-28"; // même version que workers/pilotage-notion-worker
const PAGES_MAX = 20; // garde-fou de pagination (100 lignes par page)

// Décisions de Wassim du 2026-12-04.
const STATUTS_EXCLUS = new Set(["Terminé", "Config", "Membre BNI", "Prospect BNI", "Activité BNI"]);
const ETAPES_EXCLUES = new Set(["Perdu"]);

const HORIZON_RDV = 7;
const HORIZON_ECHEANCE = 45;
const RETARD_ECHEANCE_MAX = 15;

// Champs de « Suivi contrats » : noms avec une espace au début, à garder tels quels.
const CHAMP_FACTURE = " Facture envoyée";
const CHAMP_PAIEMENT = " Paiement OK";

const NOTION = "Notion";
const MESSAGES = { 404: "base introuvable ou non partagée avec l'intégration → Réglages" };

const formatHeure = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit",
});
const formatMontant = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export async function charger({ cles, maintenant, fetch }) {
  try {
    if (!cles?.notion) throw new AccesManquant();
    const pagesPilotage = await lireBase(fetch, cles.notion, cles.basePilotage || BASE_PILOTAGE);
    const pagesSuivi = await lireBase(fetch, cles.notion, cles.baseSuivi || BASE_SUIVI, {
      property: "Type", select: { equals: "Commission BNI" },
    });
    const relances = extraireRelances(pagesPilotage, maintenant);
    const commissions = extraireCommissions(pagesSuivi);
    return {
      statut: "ok",
      elements: trierLignes([...relances, ...commissions]),
      resume: { relances: relances.length, commissions: commissions.length },
    };
  } catch (e) {
    return resultatErreur(NOTION, e, MESSAGES);
  }
}

/** Interroge une base page après page (appels à la suite, jamais en rafale). */
async function lireBase(fetch, jeton, base, filtre) {
  const pages = [];
  let curseur;
  for (let i = 0; i < PAGES_MAX; i++) {
    const corps = { page_size: 100 };
    if (filtre) corps.filter = filtre;
    if (curseur) corps.start_cursor = curseur;
    const r = await demanderJson(fetch, `${API}/databases/${base}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${jeton}`,
        "Notion-Version": VERSION_NOTION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(corps),
    });
    pages.push(...(r?.results ?? []));
    if (!r?.has_more || !r.next_cursor) break;
    curseur = r.next_cursor;
  }
  return pages;
}

/** Lignes du bloc à partir des pages « Pilotage 26/27 ». */
export function extraireRelances(pages, maintenant) {
  const aujourdhui = jourParis(maintenant);
  const lignes = [];

  for (const page of pages) {
    const p = page.properties ?? {};
    if (STATUTS_EXCLUS.has(valeurSelect(p.Statut)) || ETAPES_EXCLUES.has(valeurSelect(p["Étape"]))) continue;

    const base = { titre: texteTitre(p.Client) || "(sans nom)", lien: page.url };

    const relance = dateDebut(p.Relance);
    if (relance) {
      const jour = jourDe(relance);
      const ecart = joursEntre(aujourdhui, jour);
      if (ecart < 0) {
        lignes.push({ ...base, detail: `À relancer — en retard de ${-ecart} j`, date: jour, alerte: "rouge" });
      } else if (ecart === 0) {
        lignes.push({ ...base, detail: "À relancer aujourd'hui", date: jour });
      }
    }

    const rdv = dateDebut(p["RDV prévu"]);
    if (rdv) {
      const jour = jourDe(rdv);
      const ecart = joursEntre(aujourdhui, jour);
      if (ecart >= 0 && ecart <= HORIZON_RDV) {
        const heure = rdv.includes("T") ? ` à ${formatHeure.format(new Date(rdv))}` : "";
        lignes.push({ ...base, detail: `RDV prévu le ${jourCourt(jour)}${heure}`, date: jour });
      }
    }

    const debut = dateDebut(p["Début"]);
    const duree = p["Durée mois"]?.number;
    if (debut && Number.isInteger(duree) && duree > 0) {
      const echeance = ajouterMois(jourDe(debut), duree);
      const ecart = joursEntre(aujourdhui, echeance);
      if (ecart >= 0 && ecart <= HORIZON_ECHEANCE) {
        lignes.push({
          ...base, date: echeance, alerte: "orange",
          detail: `Échéance du contrat le ${jourCourt(echeance)} (dans ${ecart} j)`,
        });
      } else if (ecart < 0 && -ecart < RETARD_ECHEANCE_MAX) {
        lignes.push({
          ...base, date: echeance, alerte: "rouge",
          detail: `Échéance du contrat dépassée depuis ${-ecart} j (${jourCourt(echeance)})`,
        });
      }
    }
  }
  return lignes;
}

/** Commissions BNI ouvertes à partir des pages « Suivi contrats ». */
export function extraireCommissions(pages) {
  const lignes = [];
  for (const page of pages) {
    const p = page.properties ?? {};
    if (valeurSelect(p.Type) !== "Commission BNI") continue;
    if (valeurSelect(p[CHAMP_PAIEMENT])) continue; // payée : close

    const date = dateDebut(p.Date);
    const ligne = {
      titre: `BNI — commission ${texteTitre(p.Clients) || "(sans nom)"}`,
      lien: page.url,
      ...(date ? { date: jourDe(date) } : {}),
    };
    if (p[CHAMP_FACTURE]?.checkbox) {
      lignes.push({ ...ligne, detail: "En attente de paiement" });
    } else {
      const tarif = p["Tarif prestation"]?.number;
      const montant = Number.isFinite(tarif) ? ` · ${formatMontant.format(tarif)} €` : "";
      lignes.push({ ...ligne, detail: `À facturer${montant}`, alerte: "orange" });
    }
  }
  return lignes;
}

// --- lecture des propriétés Notion -----------------------------------------

function valeurSelect(prop) {
  return prop?.select?.name ?? null;
}

function texteTitre(prop) {
  return (prop?.title ?? []).map((t) => t.plain_text ?? "").join("").trim();
}

function dateDebut(prop) {
  return prop?.date?.start ?? null;
}

/** Jour parisien d'une date Notion (date seule ou date-heure avec fuseau). */
function jourDe(valeur) {
  return valeur.includes("T") ? jourParis(new Date(valeur)) : valeur.slice(0, 10);
}

function jourCourt(jour) {
  return `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;
}
