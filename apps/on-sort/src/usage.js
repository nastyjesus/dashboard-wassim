// Compteur d'usage, côté app : quatre événements et rien sur la personne.
//
//  - app_ouverte    une fois par visite (ni au rechargement, ni au retour de Google)
//  - top_affiche    une fois par visite, dès qu'une liste montre une sortie
//  - sortie_gardee  une fois par sortie et par visite
//  - compte_cree    à la création, pas à la reconnexion
//
// La ville et les étiquettes du lien (utm_*) partent avec. Tout le reste vit
// en mémoire : fermer la page l'oublie. Seule exception, l'exclusion d'un
// appareil par `?compteur=non`, retenue sur cet appareil pour que ses visites
// ne comptent pas (`?compteur=oui` l'annule).
//
// Règle : ça ne bloque rien. Réseau coupé, compteur en panne : l'app continue.

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WORKER_URL } from './config.js';

const CLE_EXCLU = 'onsort:horsCompteur';
const dejaCompte = new Set();
let provenance = {};
let suiteDeVisite = false;
let robot = false;
let demarrage = null;

const surWeb = () => Platform.OS === 'web' && typeof window !== 'undefined';

/** Rechargement, page précédente ou retour de connexion : même visite. */
function estSuiteDeVisite(url) {
  const type = performance.getEntriesByType?.('navigation')?.[0]?.type;
  if (type === 'reload' || type === 'back_forward') return true;
  if (/access_token=|error_description=/.test(url.hash)) return true;
  return /^https:\/\/([a-z0-9-]+\.supabase\.co|accounts\.google\.com)\//.test(document.referrer);
}

function lireArrivee() {
  if (!surWeb()) return null;
  const url = new URL(window.location.href);
  const q = (nom) => url.searchParams.get(nom) || undefined;
  provenance = {
    source: q('utm_source'), support: q('utm_medium'), campagne: q('utm_campaign'), contenu: q('utm_content'),
  };
  robot = navigator.webdriver === true;
  suiteDeVisite = estSuiteDeVisite(url);
  const choix = q('compteur');
  if (choix !== 'non' && choix !== 'oui') return null;
  url.searchParams.delete('compteur');
  window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  return choix;
}

/**
 * À appeler en premier au lancement, avant que l'URL soit nettoyée.
 * @returns {Promise<{exclu: boolean, choix: 'oui'|'non'|null}>} `choix` est
 *   rempli quand le lien d'exclusion vient d'être ouvert ; il vaut null si
 *   l'appareil n'a pas pu le retenir.
 */
export function demarrerUsage() {
  if (!demarrage) {
    let choix = null;
    try { choix = lireArrivee(); } catch { /* URL ou history indisponible */ }
    demarrage = (async () => {
      try {
        if (choix === 'non') await AsyncStorage.setItem(CLE_EXCLU, '1');
        if (choix === 'oui') await AsyncStorage.removeItem(CLE_EXCLU);
        return { exclu: (await AsyncStorage.getItem(CLE_EXCLU)) === '1', choix };
      } catch {
        return { exclu: choix === 'non', choix: null };
      }
    })();
  }
  return demarrage;
}

/** Cet appareil est-il exclu des compteurs ? */
export const horsCompteur = async () => (await demarrerUsage()).exclu;

/**
 * Compte un événement. À appeler sans `await`.
 * @param {'app_ouverte'|'top_affiche'|'sortie_gardee'|'compte_cree'} evt
 * @param {string} [ville] id de ville (config.js)
 * @param {string} [detail] distingue deux événements du même nom ; reste sur l'appareil
 */
export async function compterUsage(evt, ville, detail = '') {
  try {
    const cle = `${evt}|${detail}`;
    if (dejaCompte.has(cle)) return;
    dejaCompte.add(cle);
    if (await horsCompteur()) return;
    if (suiteDeVisite && (evt === 'app_ouverte' || evt === 'top_affiche')) return;
    await fetch(`${WORKER_URL}/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evt, ville, provenance, robot: robot || undefined }),
      keepalive: true,
    });
  } catch {
    // tant pis, ce n'est qu'un compteur
  }
}
