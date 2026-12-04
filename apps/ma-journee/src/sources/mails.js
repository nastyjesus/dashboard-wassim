// Source « Mails » : Gmail, non lus de la boîte principale des 3 derniers jours.
// Les messages sont lus un par un (jamais en rafale). Le jeton d'accès Google
// est fourni par `jetonGoogle()` (voir google-auth.js).

import { jourParis, joursEntre } from "../dates.js";
import { demanderJson, resultatErreur, AccesManquant } from "./erreurs.js";

const API = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const REQUETE = "in:inbox is:unread category:primary newer_than:3d";
const MAX = 10;
const MAILS = "Mails";

export async function charger({ maintenant, fetch, jetonGoogle }) {
  try {
    if (typeof jetonGoogle !== "function") throw new AccesManquant();
    const jeton = await jetonGoogle();
    if (!jeton) throw new AccesManquant();
    const options = { method: "GET", headers: { Authorization: `Bearer ${jeton}`, Accept: "application/json" } };

    const liste = await demanderJson(fetch, `${API}?${new URLSearchParams({ q: REQUETE, maxResults: String(MAX) })}`, options);
    const messages = [];
    for (const { id } of liste?.messages ?? []) {
      const p = new URLSearchParams({ format: "metadata" });
      for (const entete of ["From", "Subject", "Date"]) p.append("metadataHeaders", entete);
      messages.push(await demanderJson(fetch, `${API}/${encodeURIComponent(id)}?${p}`, options));
    }

    const elements = messages
      .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
      .map((m) => formaterMail(m, maintenant));
    const estimation = liste?.resultSizeEstimate ?? elements.length;
    return { statut: "ok", elements, resume: { estimation, pied: pied(estimation) } };
  } catch (e) {
    return resultatErreur(MAILS, e);
  }
}

function pied(n) {
  if (!n) return "aucun non lu sur 3 jours";
  return `environ ${n} non ${n > 1 ? "lus" : "lu"} sur 3 jours`;
}

/** Ligne du bloc pour un message Gmail (format metadata). */
export function formaterMail(message, maintenant) {
  const entetes = Object.fromEntries(
    (message.payload?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]),
  );
  const recu = new Date(Number(message.internalDate));
  const objet = decoderEntete(entetes.subject).trim() || "(sans objet)";
  return {
    titre: nomExpediteur(entetes.from),
    detail: `${objet} · ${depuis(recu, maintenant)}`,
    date: jourParis(recu),
    lien: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(message.threadId)}`,
  };
}

/** Nom de l'expéditeur, sinon son adresse. */
export function nomExpediteur(from) {
  const valeur = decoderEntete(from).trim();
  if (!valeur) return "(expéditeur inconnu)";
  const r = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(valeur);
  if (r) return r[1].trim() || r[2].trim();
  return valeur;
}

/** Ancienneté lisible d'un instant par rapport à `maintenant`. */
export function depuis(instant, maintenant) {
  const minutes = Math.floor((maintenant - instant) / 60_000);
  const jours = joursEntre(instant, maintenant);
  if (jours <= 0) {
    if (minutes < 1) return "à l'instant";
    if (minutes < 60) return `il y a ${minutes} min`;
    return `il y a ${Math.floor(minutes / 60)} h`;
  }
  return jours === 1 ? "hier" : `il y a ${jours} j`;
}

/**
 * Décode les mots encodés d'un en-tête (RFC 2047, =?charset?B|Q?…?=).
 * Sans effet sur un texte déjà décodé.
 */
export function decoderEntete(valeur) {
  if (!valeur) return "";
  return valeur
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (tout, charset, mode, texte) => {
      try {
        const octets = mode.toUpperCase() === "B" ? Buffer.from(texte, "base64") : octetsQ(texte);
        return new TextDecoder(charset.toLowerCase()).decode(octets);
      } catch {
        return tout;
      }
    });
}

function octetsQ(texte) {
  const octets = [];
  const t = texte.replace(/_/g, " ");
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) {
      octets.push(parseInt(t.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      octets.push(t.charCodeAt(i));
    }
  }
  return Uint8Array.from(octets);
}
