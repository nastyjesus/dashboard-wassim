// Source « Argent » : Qonto (virements reçus, encaissé du mois, factures impayées).
// Paramètres d'API et règles : voir apps/ma-journee/README.md (« API Qonto »).
// Règle d'or : une facture n'est « impayée » que si aucun crédit réel ne lui
// correspond. On ne se fie jamais au seul statut de la facture.

import { jourParis, joursEntre } from "../dates.js";
import { demanderJson, resultatErreur, trierLignes, AccesManquant } from "./erreurs.js";

const API = "https://thirdparty.qonto.com";
const LIEN_APP = "https://app.qonto.com"; // aucun lien de transaction documenté
const QONTO = "Qonto";
const PAGES_MAX = 20;
const JOURS_VIREMENTS = 7;
const RETARD_ROUGE = 30;
const MS_JOUR = 86_400_000;

const formatMontant = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const euros = (centimes) => `${formatMontant.format(centimes / 100)} €`;

export async function charger({ cles, maintenant, fetch }) {
  try {
    if (!cles?.qontoIdentifiant || !cles?.qontoCle) throw new AccesManquant();
    const appeler = (chemin, params) => demanderJson(fetch, `${API}${chemin}?${params}`, {
      method: "GET",
      headers: { Authorization: `${cles.qontoIdentifiant}:${cles.qontoCle}`, Accept: "application/json" },
    });

    const { organization } = await appeler("/v2/organization", new URLSearchParams());
    const comptes = (organization?.bank_accounts ?? [])
      .filter((c) => c.status === "active" && !c.is_external_account);

    const factures = await toutesLesPages((page) => appeler("/v2/client_invoices", new URLSearchParams({
      "filter[status]": "unpaid", per_page: "100", page: String(page),
    })), "client_invoices");

    const debut = debutLecture(factures, maintenant);
    const credits = [];
    for (const compte of comptes) {
      credits.push(...await toutesLesPages((page) => {
        const p = new URLSearchParams({
          bank_account_id: compte.id, side: "credit",
          settled_at_from: debut, settled_at_to: maintenant.toISOString(),
          per_page: "100", page: String(page),
        });
        p.append("status[]", "completed");
        return appeler("/v2/transactions", p);
      }, "transactions"));
    }

    const virements = virementsRecents(credits, maintenant);
    const lignesFactures = rapprocher(factures, credits, maintenant);
    const impayees = lignesFactures.filter((l) => l.detail.startsWith("Impayée")).length;
    return {
      statut: "ok",
      elements: trierLignes([...lignesFactures, ...virements]),
      resume: {
        encaisseMoisCentimes: encaisseDuMois(credits, maintenant),
        virements7j: virements.length,
        impayees,
        rapprochees: lignesFactures.length - impayees,
        pied: "BP non lue",
      },
    };
  } catch (e) {
    return resultatErreur(QONTO, e);
  }
}

async function toutesLesPages(demander, cle) {
  const elements = [];
  let page = 1;
  for (let i = 0; i < PAGES_MAX && page; i++) {
    const r = await demander(page);
    elements.push(...(r?.[cle] ?? []));
    page = r?.meta?.next_page ?? null;
  }
  return elements;
}

/**
 * Début de lecture des crédits : le plus ancien jour parmi l'émission de la
 * plus vieille facture impayée, le 1er du mois et J−7 ; moins un jour de marge
 * pour le fuseau (le filtrage fin se fait en jour parisien).
 */
function debutLecture(factures, maintenant) {
  const aujourdhui = jourParis(maintenant);
  const candidats = [
    `${aujourdhui.slice(0, 8)}01`,
    decaler(aujourdhui, -JOURS_VIREMENTS),
    ...factures.map((f) => f.issue_date).filter(Boolean),
  ];
  const plusAncien = candidats.sort()[0];
  return new Date(Date.parse(`${plusAncien}T00:00:00.000Z`) - MS_JOUR).toISOString();
}

const estCreditRegle = (t) => t.side === "credit" && t.status === "completed" && t.settled_at;
const jourCredit = (t) => jourParis(new Date(t.settled_at));

/** Somme, en centimes, des crédits réglés dans le mois civil parisien en cours. */
export function encaisseDuMois(credits, maintenant) {
  const mois = jourParis(maintenant).slice(0, 7);
  return credits
    .filter((t) => estCreditRegle(t) && jourCredit(t).slice(0, 7) === mois)
    .reduce((somme, t) => somme + t.amount_cents, 0);
}

/** Crédits réglés des 7 derniers jours, du plus récent au plus ancien. */
export function virementsRecents(credits, maintenant) {
  const aujourdhui = jourParis(maintenant);
  return credits
    .filter(estCreditRegle)
    .map((t) => ({ t, jour: jourCredit(t) }))
    .filter(({ jour }) => {
      const age = joursEntre(jour, aujourdhui);
      return age >= 0 && age <= JOURS_VIREMENTS;
    })
    .sort((a, b) => b.t.settled_at.localeCompare(a.t.settled_at))
    .map(({ t, jour }) => ({
      titre: t.clean_counterparty_name || t.label || "(contrepartie inconnue)",
      detail: `Virement reçu · ${euros(t.amount_cents)}`,
      date: jour,
      lien: LIEN_APP,
    }));
}

/**
 * Rapproche les factures non soldées des crédits réels. Une facture est payée
 * si un crédit non encore utilisé a le même montant, une contrepartie qui
 * contient tous les mots du nom du client, et un jour de règlement ≥ émission.
 * Factures traitées de la plus ancienne à la plus récente.
 */
export function rapprocher(factures, credits, maintenant) {
  const aujourdhui = jourParis(maintenant);
  const disponibles = credits
    .filter(estCreditRegle)
    .map((t) => ({ t, jour: jourCredit(t), mots: motsContrepartie(t), utilise: false }))
    .sort((a, b) => a.t.settled_at.localeCompare(b.t.settled_at));

  const ordre = [...factures].sort((a, b) =>
    (a.issue_date ?? "").localeCompare(b.issue_date ?? "") || (a.number ?? "").localeCompare(b.number ?? ""));

  return ordre.map((f) => {
    const client = nomClient(f.client);
    const motsClient = normaliser(client).split(" ").filter(Boolean);
    const montant = f.total_amount_cents;
    const base = {
      titre: `${client} — ${f.number ?? "(sans numéro)"}`,
      lien: f.invoice_url || LIEN_APP,
    };

    const credit = motsClient.length === 0 ? null : disponibles.find((c) =>
      !c.utilise
      && c.t.amount_cents === montant
      && (!f.issue_date || c.jour >= f.issue_date)
      && motsClient.every((m) => c.mots.has(m)));

    if (credit) {
      credit.utilise = true;
      return { ...base, date: credit.jour, detail: `Payée (virement du ${jourCourt(credit.jour)}) · ${euros(montant)}` };
    }

    const echeance = f.due_date || f.issue_date;
    const retard = echeance ? joursEntre(echeance, aujourdhui) : 0;
    if (retard > 0) {
      return {
        ...base, date: echeance,
        detail: `Impayée · ${euros(montant)} · retard ${retard} j`,
        alerte: retard > RETARD_ROUGE ? "rouge" : "orange",
      };
    }
    return {
      ...base, ...(echeance ? { date: echeance } : {}),
      detail: `Impayée · ${euros(montant)}${echeance ? ` · échéance le ${jourCourt(echeance)}` : ""}`,
    };
  });
}

/** Nom affichable du client d'une facture (société ou personne). */
export function nomClient(client) {
  if (!client) return "(client inconnu)";
  if (client.name) return client.name;
  const personne = [client.first_name, client.last_name].filter(Boolean).join(" ");
  return personne || "(client inconnu)";
}

/** Minuscules, sans accents, ponctuation remplacée par des espaces. */
export function normaliser(texte) {
  return (texte ?? "")
    .normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function motsContrepartie(t) {
  return new Set(`${normaliser(t.label)} ${normaliser(t.clean_counterparty_name)}`.split(" ").filter(Boolean));
}

function decaler(jour, nbJours) {
  return new Date(Date.parse(`${jour}T00:00:00.000Z`) + nbJours * MS_JOUR).toISOString().slice(0, 10);
}

function jourCourt(jour) {
  return `${jour.slice(8, 10)}/${jour.slice(5, 7)}`;
}
