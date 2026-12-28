// Compteur d'usage : quatre événements, additionnés par jour, par ville et par
// provenance dans une base D1 (voir schema-usage.sql).
//
// On n'écrit jamais une ligne par visiteur : chaque envoi ajoute 1 à un total.
// Ni identifiant, ni adresse IP, ni heure, ni âge, ni position. Le serveur ne
// peut donc pas relier deux événements à une même personne.
//
// Le compteur ne doit jamais gêner l'app : sans base, ou base en panne, la
// route répond quand même 202.

import { villeParId } from './villes.js';

export const EVENEMENTS = ['app_ouverte', 'top_affiche', 'sortie_gardee', 'compte_cree'];

/** Combinaisons ville × provenance distinctes par jour. Au-delà, la provenance
 *  est rangée dans « autre » : des liens fabriqués ne peuvent pas gonfler la base. */
export const COMBINAISONS_MAX = 500;
/** Durée de garde des totaux : 25 mois, de quoi comparer deux années. */
const MOIS_GARDES = 25;
const CORPS_MAX = 2048;
const ROBOTS = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|preview|monitor|curl|wget|python|node-fetch|axios|go-http|phantom|puppeteer|playwright/i;

/** Jour AAAA-MM-JJ à Paris. */
export function jourParis(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(date);
}

/** Lundi de la semaine d'un jour AAAA-MM-JJ. */
export function lundiDe(jour) {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Étiquette de campagne : minuscules, sans accent, 60 caractères. Ce qui
 *  ressemble à un e-mail ou à un téléphone n'est pas gardé. */
export function etiquette(valeur) {
  const v = typeof valeur === 'string' ? valeur.trim() : '';
  if (!v) return '';
  if (v.includes('@') || /(^|\D)(0|\+?33)[ .-]?[1-9]([ .-]?\d{2}){4}(\D|$)/.test(v)) return 'autre';
  return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'autre';
}

/** Une page web étrangère à l'app ne compte pas. Sans en-tête Origin (future
 *  app Android), on accepte. */
function origineAdmise(request, env) {
  const origine = request.headers.get('Origin');
  if (!origine) return true;
  return (env.ORIGINES_USAGE || '').split(',').map((o) => o.trim()).includes(origine);
}

/**
 * Reçoit un événement. Rend toujours un résultat, jamais d'exception.
 * @returns {Promise<{status: number, corps: object}>}
 */
export async function recevoirUsage(request, env, maintenant = new Date()) {
  if (!origineAdmise(request, env)) return { status: 403, corps: { error: 'origine' } };
  const texte = await request.text().catch(() => '');
  if (texte.length > CORPS_MAX) return { status: 413, corps: { error: 'trop_gros' } };
  let c = null;
  try { c = JSON.parse(texte); } catch { /* corps illisible : 400 plus bas */ }
  if (!c || !EVENEMENTS.includes(c.evt)) return { status: 400, corps: { error: 'bad_request' } };
  if (!env.USAGE) return { status: 202, corps: { ok: false } };

  const robot = c.robot === true || ROBOTS.test(request.headers.get('User-Agent') || '') ? 1 : 0;
  // Les robots sont comptés à part, sans détail : ils n'apprennent rien.
  const ville = !robot && villeParId(c.ville) ? c.ville : '';
  const p = c.provenance && typeof c.provenance === 'object' ? c.provenance : {};
  const prov = robot ? ['', '', '', ''] : [p.source, p.support, p.campagne, p.contenu].map(etiquette);
  const jour = jourParis(maintenant);
  try {
    const maj = await env.USAGE.prepare(
      `UPDATE usage_jour SET n = n + 1 WHERE jour = ?1 AND evt = ?2 AND ville = ?3
       AND source = ?4 AND support = ?5 AND campagne = ?6 AND contenu = ?7 AND robot = ?8`,
    ).bind(jour, c.evt, ville, ...prov, robot).run();
    if (!maj.meta.changes) {
      const { total } = await env.USAGE.prepare('SELECT COUNT(*) AS total FROM usage_jour WHERE jour = ?1').bind(jour).first();
      const garde = total < COMBINAISONS_MAX ? prov : ['autre', '', '', ''];
      // Deux premiers envois simultanés : le second s'ajoute au premier.
      await env.USAGE.prepare(
        `INSERT INTO usage_jour (jour, evt, ville, source, support, campagne, contenu, robot, n)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
         ON CONFLICT DO UPDATE SET n = n + 1`,
      ).bind(jour, c.evt, ville, ...garde, robot).run();
    }
    return { status: 202, corps: { ok: true } };
  } catch (e) {
    console.error('compteur, écriture :', e.message || e);
    return { status: 202, corps: { ok: false } };
  }
}

/** Additionne des lignes {cle, evt, n} en tableau, une ligne par clé. */
function pivoter(lignes, cleDe, champs) {
  const par = new Map();
  for (const l of lignes) {
    const cle = cleDe(l);
    if (!par.has(cle)) par.set(cle, { ...champs(l), ...Object.fromEntries(EVENEMENTS.map((e) => [e, 0])) });
    par.get(cle)[l.evt] += l.n;
  }
  return [...par.values()];
}

/** Lecture pour l'admin : totaux, jours, semaines, villes, provenances, robots. */
export async function lireUsage(env, jours, maintenant = new Date()) {
  const fin = jourParis(maintenant);
  const d = new Date(`${fin}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (jours - 1));
  const debut = d.toISOString().slice(0, 10);
  const lire = (colonnes, robot) => env.USAGE.prepare(
    `SELECT ${colonnes}evt, SUM(n) AS n FROM usage_jour WHERE jour BETWEEN ?1 AND ?2 AND robot = ${robot} GROUP BY ${colonnes}evt`,
  ).bind(debut, fin);
  const [rJour, rVille, rProv, rRobot] = (await env.USAGE.batch([
    lire('jour, ', 0), lire('ville, ', 0), lire('source, support, campagne, contenu, ', 0), lire('', 1),
  ])).map((r) => r.results);

  // Tous les jours de la période, même ceux à zéro.
  const vides = [];
  for (const j = new Date(d); vides.length < jours; j.setUTCDate(j.getUTCDate() + 1)) {
    vides.push({ jour: j.toISOString().slice(0, 10), evt: EVENEMENTS[0], n: 0 });
  }
  const parJour = [...vides, ...rJour];
  const tri = (a, b) => b.app_ouverte - a.app_ouverte || b.top_affiche - a.top_affiche;
  const somme = (lignes) => pivoter([{ evt: EVENEMENTS[0], n: 0 }, ...lignes], () => '', () => ({}))[0];
  return {
    debut, fin,
    totaux: somme(rJour),
    robots: somme(rRobot),
    parJour: pivoter(parJour, (l) => l.jour, (l) => ({ jour: l.jour })),
    parSemaine: pivoter(parJour, (l) => lundiDe(l.jour), (l) => ({ semaine: lundiDe(l.jour) })),
    parVille: pivoter(rVille, (l) => l.ville, (l) => ({ ville: l.ville })).sort(tri),
    parProvenance: pivoter(rProv, (l) => JSON.stringify([l.source, l.support, l.campagne, l.contenu]),
      ({ source, support, campagne, contenu }) => ({ source, support, campagne, contenu })).sort(tri),
  };
}

/** Efface les totaux de plus de 25 mois (passage du matin). */
export async function purgerUsage(env, maintenant = new Date()) {
  if (!env.USAGE) return 0;
  const d = new Date(maintenant);
  d.setUTCMonth(d.getUTCMonth() - MOIS_GARDES);
  const r = await env.USAGE.prepare('DELETE FROM usage_jour WHERE jour < ?1').bind(jourParis(d)).run();
  return r.meta.changes;
}
