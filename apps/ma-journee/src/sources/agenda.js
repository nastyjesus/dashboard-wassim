// Source « Agenda » : Google Calendar, agenda principal.
// RDV d'aujourd'hui (jour de Paris) + premier événement de demain en pied de bloc.
// Le jeton d'accès Google est fourni par `jetonGoogle()` (voir google-auth.js).

import { jourParis, debutEtFinJourParis } from "../dates.js";
import { demanderJson, resultatErreur, AccesManquant } from "./erreurs.js";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const AGENDA = "Agenda";
const MAX_JOUR = 50;

const formatHeure = new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit",
});

export async function charger({ maintenant, fetch, jetonGoogle }) {
  try {
    if (typeof jetonGoogle !== "function") throw new AccesManquant();
    const jeton = await jetonGoogle();
    if (!jeton) throw new AccesManquant();

    const lire = (bornes, max) => demanderJson(fetch, `${API}?${new URLSearchParams({
      timeMin: bornes.debut, timeMax: bornes.fin,
      singleEvents: "true", orderBy: "startTime",
      maxResults: String(max), timeZone: "Europe/Paris",
    })}`, { method: "GET", headers: { Authorization: `Bearer ${jeton}`, Accept: "application/json" } });

    const aujourdhui = debutEtFinJourParis(maintenant);
    const evenements = await lire(aujourdhui, MAX_JOUR);
    const lendemain = await lire(debutEtFinJourParis(new Date(aujourdhui.fin)), 1);

    const elements = formaterEvenements(evenements?.items);
    return {
      statut: "ok",
      elements,
      resume: { rdv: elements.length, pied: piedDemain(lendemain?.items) },
    };
  } catch (e) {
    return resultatErreur(AGENDA, e);
  }
}

/** Lignes du bloc, dans l'ordre de Google (journée entière d'abord, puis par heure). */
export function formaterEvenements(items) {
  return retenus(items)
    .map((e) => {
      const morceaux = [horaire(e), e.location].filter(Boolean);
      return {
        titre: e.summary?.trim() || "(sans titre)",
        detail: morceaux.join(" · "),
        date: jourDebut(e),
        lien: e.htmlLink,
      };
    });
}

function piedDemain(items) {
  const [e] = retenus(items);
  if (!e) return "Demain : rien de prévu";
  const quand = e.start?.dateTime ? formatHeure.format(new Date(e.start.dateTime)) : "toute la journée";
  return `Demain : ${quand} · ${e.summary?.trim() || "(sans titre)"}`;
}

/** Événements à montrer : ni annulés, ni refusés par moi. */
function retenus(items) {
  return (items ?? []).filter((e) => e.status !== "cancelled" && !estRefuse(e));
}

function estRefuse(e) {
  return (e.attendees ?? []).some((a) => a.self && a.responseStatus === "declined");
}

function horaire(e) {
  if (!e.start?.dateTime) return "Toute la journée";
  const debut = formatHeure.format(new Date(e.start.dateTime));
  return e.end?.dateTime ? `${debut}–${formatHeure.format(new Date(e.end.dateTime))}` : debut;
}

function jourDebut(e) {
  if (e.start?.dateTime) return jourParis(new Date(e.start.dateTime));
  return e.start?.date ?? undefined;
}
