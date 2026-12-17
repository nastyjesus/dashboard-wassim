// Client du worker on-sort-poc. L'app ne calcule rien : elle affiche le top
// pré-mâché par le worker (sources, scoring, météo).

import { WORKER_URL, RAYON_DEFAUT_KM } from './config.js';

/**
 * @param {{dateISO: string, lat: number, lon: number, age: number, rayonKm?: number, dept?: string, code?: string}} params
 * @returns {Promise<object>} la réponse /top du worker
 */
export async function chargerTop({ dateISO, lat, lon, age, rayonKm = RAYON_DEFAUT_KM, dept, code }) {
  let url = `${WORKER_URL}/top?date=${dateISO}&lat=${lat}&lon=${lon}&age=${age}&rayon=${rayonKm}`;
  if (dept) url += `&dept=${encodeURIComponent(dept)}`;
  if (code) url += `&code=${encodeURIComponent(code)}`;
  const controleur = new AbortController();
  const minuteur = setTimeout(() => controleur.abort(), 15000);
  let res;
  try {
    res = await fetch(url, { signal: controleur.signal });
  } catch (e) {
    // Messages dans la voix de l'app (charte §6), jamais l'anglais du navigateur
    // (« Failed to fetch », « signal is aborted… »).
    throw new Error(controleur.signal.aborted
      ? 'Le service met trop de temps à répondre. On réessaie ?'
      : 'Pas de réseau. Vérifie ta connexion et on réessaie ?');
  } finally {
    clearTimeout(minuteur);
  }
  if (!res.ok) {
    throw new Error(res.status >= 500
      ? 'Le service des sorties est surchargé. Réessaie dans une minute.'
      : `Le service a refusé la demande (${res.status}). Réessaie plus tard.`);
  }
  try {
    const data = await res.json();
    if (!data || typeof data !== 'object') throw new Error('réponse vide');
    return data;
  } catch {
    throw new Error('Réponse illisible du service des sorties. Réessaie dans une minute.');
  }
}
