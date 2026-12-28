// Encart « Le top du moment » des pages thématiques du site WordPress
// (papaparfait.fr, périmètre Cowork) : « Que faire à Rennes ce week-end avec
// les enfants », « … avec un enfant de 2 ans », « … quand il pleut »…
//
//   GET /encart?ville=rennes&page=ce-week-end[&jour=dimanche]
//     → un fragment HTML (200), ou 204 si rien à montrer (hors saison, top vide).
//   GET /encart?…&format=compact[&titre=&gabarit=&position=&zone=&etat=chargement]
//     → variante compacte à hauteur fixe (2 sorties), toujours 200 — voir
//       plus bas « Variante compacte » et docs/papa-parfait/encart-compact/CONTRAT.md.
//   GET /encart.json?… → la même variante compacte en JSON (chargement en JS).
//
// Décisions de Wassim (7 octobre 2026) : texte durable rédigé par Cowork +
// cet encart, inséré CÔTÉ SERVEUR par un shortcode WordPress (Google le lit
// comme du texte) ; bouton vers l'app avec ville et âge préremplis ; pages
// d'abord pour Rennes, Nantes, Bordeaux, Lille et Paris.
//
// Le fragment ne dépend d'aucune feuille de style : classes « pp-encart-* »
// que le thème peut habiller, et un style minimal en ligne.

import { scorer, selectionner, dedoublonner } from './scoring.js';
import { villeParId } from './villes.js';
import { corsHeaders, jsonResponse } from './cors.js';

const LIEN_APP = 'https://papa-parfait-web.loumiwassim.workers.dev';
const AGE_DEFAUT = 3;

const plus = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const jourSemaine = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
/** Prochain jour de la semaine `j` (0 = dimanche), aujourd'hui compris. */
const prochain = (iso, j) => plus(iso, (j - jourSemaine(iso) + 7) % 7);
/** Prochain lundi, mardi, jeudi ou vendredi (jours d'école), aujourd'hui compris. */
function prochainJourEcole(iso) {
  let d = iso;
  while (![1, 2, 4, 5].includes(jourSemaine(d))) d = plus(d, 1);
  return d;
}
/** Dans une fenêtre saisonnière : le prochain samedi qui y tombe, sinon le premier jour à venir ; null hors saison. */
function dateSaison(iso, debut, fin) {
  if (iso > fin) return null;
  const depart = iso < debut ? debut : iso;
  const samedi = prochain(depart, 6);
  return samedi <= fin ? samedi : depart;
}

const aLaRaison = (r) => (ev) => (ev.raisons || []).includes(r);
const duGenre = (g) => (ev) => ev.genre === g;

/**
 * Les pages. Chacune dit : quel jour, quel âge, quel filtre, et son titre.
 * Les saisons portent leurs dates 2026-2027 (vacances : zones A, B et C
 * confondues pour la Toussaint ; à mettre à jour chaque année).
 */
export const PAGES = {
  'aujourd-hui': { titre: 'aujourd’hui', date: (t) => t },
  'ce-week-end': { titre: 'ce week-end', date: (t, jour) => prochain(t, jour === 'dimanche' ? 0 : 6) },
  bebe: { titre: 'avec un bébé', age: 0, date: (t) => prochain(t, 6) },
  '1-an': { titre: 'avec un enfant de 1 an', age: 1, date: (t) => prochain(t, 6) },
  '2-ans': { titre: 'avec un enfant de 2 ans', age: 2, date: (t) => prochain(t, 6) },
  '3-ans': { titre: 'avec un enfant de 3 ans', age: 3, date: (t) => prochain(t, 6) },
  '4-5-ans': { titre: 'avec un enfant de 4-5 ans', age: 4, date: (t) => prochain(t, 6) },
  '6-10-ans': { titre: 'avec un enfant de 6 à 10 ans', age: 7, date: (t) => prochain(t, 6) },
  'quand-il-pleut': { titre: 'quand il pleut', pluie: true, date: (t) => prochain(t, 6) },
  gratuit: { titre: 'gratuitement', filtre: (ev) => ev.gratuit === true || aLaRaison('Gratuit')(ev), date: (t) => prochain(t, 6) },
  'apres-l-ecole': { titre: 'après l’école', filtre: aLaRaison('Après l’école'), date: prochainJourEcole },
  'vacances-toussaint': { titre: 'pendant les vacances de la Toussaint', date: (t) => dateSaison(t, '2026-10-17', '2026-11-01') },
  // Halloween : la semaine qui précède, là où se concentrent les animations.
  halloween: { titre: 'pour Halloween', filtre: duGenre('halloween'), date: (t) => dateSaison(t, '2026-10-24', '2026-11-01') },
  noel: { titre: 'pour Noël', filtre: duGenre('noel'), date: (t) => dateSaison(t, '2026-11-28', '2026-12-24') },
  carnaval: { titre: 'pour le carnaval', filtre: duGenre('parade'), date: (t) => dateSaison(t, '2027-02-06', '2027-03-14') },
};

const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function dateLongue(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/**
 * Le jour affiché dans le titre. Les pages d'âge ou de situation visent le
 * prochain samedi : un lundi, « samedi 17 octobre » seul passait pour une
 * erreur de date. Dans la semaine à venir, on écrit donc « ce samedi 17 octobre ».
 */
function quand(dateISO, aujourdhui) {
  const d = dateLongue(dateISO);
  return aujourdhui && dateISO > aujourdhui && dateISO <= plus(aujourdhui, 6) ? `ce ${d}` : d;
}

/** Mention exigée par les licences (DATAtourisme, Que faire à Paris) — même règle que l'app. */
function mention(ev) {
  if (!ev.source) return null;
  if (!ev.majLe) return `Source : ${ev.source}`;
  const [a, m, j] = ev.majLe.split('-');
  return `Source : ${ev.source}, mise à jour le ${j}/${m}/${a}`;
}

/** Les pastilles utiles hors de l'app : âge, gratuit, à l'abri, à ne pas rater. */
const PASTILLES = /^(\d|Dès|Gratuit|À l’abri|À ne pas rater|Après l’école|Pensé pour)/;

export function rendre({ ville, page, dateISO, aujourdhui, age, top }) {
  // L'app ne connaît que 0-5 ans (contrat site ↔ app) : la page « 6-10 ans »
  // envoie 5, l'âge le plus proche, plutôt qu'un 7 que l'app ramènerait à 3.
  const lien = `${LIEN_APP}/?ville=${encodeURIComponent(ville.id)}&age=${Math.min(age, 5)}`;
  const items = top.map((ev) => {
    const lieu = [ev.lieuNom, ev.ville].filter(Boolean).join(', ');
    const tags = (ev.raisons || []).filter((r) => PASTILLES.test(r)).slice(0, 3);
    const m = mention(ev);
    return '<li class="pp-encart-sortie" style="margin:0 0 14px">'
      + `<strong class="pp-encart-titre">${echapper(ev.titre)}</strong>`
      + `<div class="pp-encart-infos" style="font-size:.95em">${echapper([lieu, ev.horaires].filter(Boolean).join(' · '))}</div>`
      + (tags.length ? `<div class="pp-encart-tags" style="font-size:.85em">${tags.map((t) => echapper(t)).join(' · ')}</div>` : '')
      + (m ? `<div class="pp-encart-source" style="font-size:.75em;opacity:.7">${echapper(m)}</div>` : '')
      + '</li>';
  }).join('');
  return `<section class="pp-encart" style="border:2px solid #1B2430;border-radius:10px;padding:16px 20px;margin:24px 0">`
    + `<h2 class="pp-encart-entete" style="margin-top:0">Le top du moment à ${echapper(ville.nom)} ${echapper(page.titre)} — ${echapper(quand(dateISO, aujourdhui))}</h2>`
    + `<ol class="pp-encart-liste" style="padding-left:20px">${items}</ol>`
    + `<p class="pp-encart-cta" style="margin-bottom:0"><a href="${echapper(lien)}" style="display:inline-block;background:#FF8A00;color:#1B2430;border:2px solid #1B2430;border-radius:999px;padding:10px 20px;font-weight:700;text-decoration:none">Voir le top du jour pour mon enfant</a></p>`
    + `<p class="pp-encart-maj" style="font-size:.75em;opacity:.7;margin-bottom:0">Sélection calculée par Papa Parfait selon l’âge, la distance, l’horaire et la météo — mise à jour plusieurs fois par jour.</p>`
    + '</section>';
}

/**
 * Calcule l'encart. `deps` : chargerSources, lireParams, lireSurcouche,
 * appliquerSurcouche (index.js) — injectés pour éviter un import circulaire.
 * @returns {Promise<{statut: number, html?: string, erreur?: string}>}
 */
export async function calculerEncart(url, env, deps, aujourdhui = new Date().toISOString().slice(0, 10)) {
  const ville = villeParId(url.searchParams.get('ville') || '');
  const page = PAGES[url.searchParams.get('page') || ''];
  if (!ville) return { statut: 400, erreur: 'ville_inconnue' };
  if (!page) return { statut: 400, erreur: 'page_inconnue' };
  const dateISO = page.date(aujourdhui, url.searchParams.get('jour'));
  if (!dateISO) return { statut: 204 }; // hors saison : rien à afficher
  const age = page.age ?? AGE_DEFAUT;
  const top = await topDuJour(env, deps, { ville, page, dateISO, age }, 5);
  if (!top.length) return { statut: 204 };
  return { statut: 200, html: rendre({ ville, page, dateISO, aujourdhui, age, top }) };
}

/** Le top scoré d'une page : même calcul pour l'encart classique (5) et le compact (2). */
async function topDuJour(env, deps, { ville, page, dateISO, age }, n) {
  const p = deps.lireParams(new URL(`https://x/top?city=${ville.id}&date=${dateISO}&age=${age}`));
  const [{ evenements: bruts, meteo }, surcouche] = await Promise.all([deps.chargerSources(env, p), deps.lireSurcouche(env)]);
  const evenements = deps.appliquerSurcouche(bruts, surcouche, dateISO);
  const ctx = {
    dateISO, lat: p.lat, lon: p.lon, age, rayonKm: p.rayonKm,
    // « Quand il pleut » : on classe comme un jour de pluie, quelle que soit la prévision.
    meteo: page.pluie ? { ...(meteo || {}), pluie: true } : meteo,
  };
  const retenus = dedoublonner(evenements).map((ev) => scorer(ev, ctx)).filter(Boolean)
    .filter(page.filtre || (() => true))
    .filter((ev) => !ev.masque);
  // Plancher à 0 : la page du site reste une vitrine remplie ; le score
  // minimum ne vaut que pour le top de l'app (voir SCORE_PLANCHER).
  return selectionner(retenus, n, 0);
}

// ─── Variante compacte (format=compact) ──────────────────────────────────────
//
// Pensée pour le haut des pages (sous le H1) : 2 sorties, un seul bouton, et
// une HAUTEUR FIXE identique dans les trois états (chargé, chargement, vide)
// pour que rien ne saute dans la page (CLS). Contrat complet, pour le site et
// le banc de contrôle : docs/papa-parfait/encart-compact/CONTRAT.md.
//
// Contrainte : WordPress fait passer le fragment par wp_kses_post. Le style en
// ligne n'utilise donc que des propriétés de `safe_style_css`
// (wp-includes/kses.php, relu le 18/11/2026 sur les branches 7.1 et trunk) et
// aucune fonction CSS (rgba() & co sont refusés par safecss_filter_attr).
// `text-overflow` et `-webkit-line-clamp` n'y sont pas : les points de
// suspension sont posés côté serveur (couper()), et les hauteurs fixes +
// overflow:hidden tiennent le gabarit quoi qu'il arrive.

/** Couleurs de la charte « Cockpit clair » (apps/on-sort/src/theme.js). */
const C = { encre: '#1B1815', panneau: '#FBFAF7', texte: '#5C554B', ligne: '#D7CFC0', accent: '#FF8A00', squelette: '#E9E4DA' };

/**
 * Gabarit, en pixels. Corps : 44 (H2) + 10 + 192 (2 cartes de 92 + 8) + 12 +
 * 44 (bouton) + 6 + 18 (« Gratuit, sans compte ») = 326. Hors tout : 326 +
 * 2 × 14 (marge interne) + 2 × 2 (cadre) = 358, que le thème compte les bords
 * dans la hauteur ou non (aucune hauteur n'est posée sur un élément à bord).
 */
export const HAUTEURS = { entete: 44, liste: 192, carte: 92, ecartCartes: 8, cta: 44, note: 18, corps: 326, horsTout: 358 };

/** Longueurs maximales affichées (caractères), estimées pour ~318 px de texte (écran de 390 px). */
export const LIMITES = { titreParam: 80, entete: 72, enteteGrand: 56, titreSortie: 64, lieu: 38, tags: 44, source: 50 };

const S = {
  section: `border:2px solid ${C.encre};border-radius:10px;padding:14px 16px;margin:24px 0;background-color:${C.panneau};color:${C.encre};font-size:16px;line-height:20px;text-align:left`,
  corps: `height:${HAUTEURS.corps}px;overflow:hidden`,
  entete: (grand) => `margin:0;padding:0;height:${HAUTEURS.entete}px;overflow:hidden;font-family:Saira Condensed,IBM Plex Sans,sans-serif;font-weight:800;color:${C.encre};`
    + (grand ? 'font-size:18px;line-height:22px' : 'font-size:15px;line-height:20px'),
  liste: `margin:10px 0 0;padding:0;list-style-type:none;height:${HAUTEURS.liste}px;overflow:hidden`,
  // Le filet de 1 px de la 2e carte est pris sur l'écart : 92 + 7 + 1 + 92 = 192.
  carte: (i) => `margin:${i ? HAUTEURS.ecartCartes - 1 : 0}px 0 0;padding:0;height:${HAUTEURS.carte}px;overflow:hidden`
    + (i ? `;border-top:1px solid ${C.ligne}` : ''),
  lienCarte: `display:block;height:${HAUTEURS.carte}px;overflow:hidden;color:${C.encre};text-decoration:none`,
  titre: 'display:block;height:40px;overflow:hidden;font-size:16px;line-height:20px;font-weight:700',
  ligne: (px) => `display:block;height:18px;overflow:hidden;white-space:nowrap;font-size:${px}px;line-height:18px;color:${C.texte}`,
  source: `display:block;height:16px;overflow:hidden;white-space:nowrap;font-size:12px;line-height:16px;color:${C.texte};opacity:.8`,
  vide: `margin:10px 0 0;padding:0 8px;height:${HAUTEURS.liste}px;overflow:hidden;display:flex;flex-direction:column;justify-content:center;text-align:center;font-size:16px;line-height:22px;color:${C.texte}`,
  ctaBloc: `margin:12px 0 0;padding:0;height:${HAUTEURS.cta}px`,
  cta: `display:block;margin:0;padding:0 4px;border:2px solid ${C.encre};border-radius:999px;background-color:${C.accent};color:${C.encre};`
    + 'font-size:14px;line-height:40px;font-weight:700;text-align:center;text-decoration:none;white-space:nowrap;overflow:hidden',
  note: `margin:6px 0 0;padding:0;height:${HAUTEURS.note}px;overflow:hidden;font-size:13px;line-height:18px;text-align:center;color:${C.texte}`,
  barre: (h, l, haut) => `display:block;height:${h}px;width:${l}%;margin:${haut}px 0 0;border-radius:4px;background-color:${C.squelette}`,
  suite: `display:block;height:18px;overflow:hidden;white-space:nowrap;margin:36px 0 0;font-size:14px;line-height:18px;text-align:center;color:${C.texte}`,
};

/** Coupe à `max` caractères au plus, sur une frontière de mot si possible, avec « … ». */
export function couper(texte, max) {
  const t = String(texte ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const brut = t.slice(0, max - 1);
  const espace = brut.lastIndexOf(' ');
  return `${(espace > max * 0.6 ? brut.slice(0, espace) : brut).replace(/[\s,.;:·–—-]+$/, '')}…`;
}

// ─── Heure de Paris ──────────────────────────────────────────────────────────

let formatParis;
function partiesParis(ms) {
  formatParis ??= new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = {};
  for (const { type, value } of formatParis.formatToParts(new Date(ms))) p[type] = Number(value);
  return p;
}
/** Décalage de Paris sur UTC à l'instant `ms`, en millisecondes (+1 h ou +2 h). */
function decalageParis(ms) {
  const p = partiesParis(ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
/** « Aujourd'hui » à Paris (YYYY-MM-DD) — pas en UTC : entre 0 h et 1 h/2 h, l'UTC est encore la veille. */
export function dateParis(maintenant = new Date()) {
  const p = partiesParis(+maintenant);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}
/** Instant (ms) du prochain minuit à Paris, changements d'heure compris. */
export function prochainMinuitParis(maintenant = new Date()) {
  const ms = +maintenant;
  const p = partiesParis(ms);
  const minuitMural = Date.UTC(p.year, p.month - 1, p.day + 1); // minuit de demain, lu comme de l'UTC
  const essai = minuitMural - decalageParis(ms);
  // Second passage : le décalage à minuit peut différer de celui de maintenant
  // si un changement d'heure tombe entre les deux.
  return minuitMural - decalageParis(essai);
}
/** Secondes jusqu'à minuit (Paris), jamais nulles ni négatives : 1 au minimum. */
export function secondesAvantMinuitParis(maintenant = new Date()) {
  return Math.max(1, Math.ceil((prochainMinuitParis(maintenant) - +maintenant) / 1000));
}

// ─── Paramètres ──────────────────────────────────────────────────────────────

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEGMENT_MAX = 30;
const ETATS = ['charge', 'chargement', 'vide'];
// eslint-disable-next-line no-control-regex
const CONTROLES = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Titre fourni par la page : texte brut, sans caractères de contrôle, borné. */
function lireTitre(brut) {
  if (brut == null) return null;
  const t = String(brut).slice(0, 400).replace(CONTROLES, ' ').replace(/\s+/g, ' ').trim();
  return t ? couper(t, LIMITES.titreParam) : null;
}

/**
 * Lit et valide les paramètres de la variante compacte.
 * @returns {{erreur: string} | {ville, page, jour, titre, etatDemande, utm: {gabarit, position, zone}}}
 */
export function lireOptionsCompact(url) {
  const q = url.searchParams;
  const ville = villeParId(q.get('ville') || '');
  const page = PAGES[q.get('page') || ''];
  if (!ville) return { erreur: 'ville_inconnue' };
  if (!page) return { erreur: 'page_inconnue' };
  const segment = (nom, defaut) => {
    const v = q.get(nom);
    if (v === null || v === '') return defaut;
    return v.length <= SEGMENT_MAX && SEGMENT.test(v) ? v : undefined;
  };
  const utm = {
    gabarit: segment('gabarit', q.get('page')),
    position: segment('position', 'h1'),
    zone: segment('zone', ville.id),
  };
  for (const [nom, v] of Object.entries(utm)) {
    if (v === undefined) return { erreur: `${nom}_invalide` };
  }
  const etat = q.get('etat');
  if (etat !== null && etat !== '' && etat !== 'chargement') return { erreur: 'etat_invalide' };
  return {
    ville, page, jour: q.get('jour'), titre: lireTitre(q.get('titre')),
    etatDemande: etat === 'chargement' ? 'chargement' : null, utm,
  };
}

/** Lien vers l'app : ville et âge (lus par apps/on-sort/src/lien.js) + mesure de campagne. */
export function lienAppCompact(villeId, age, { gabarit, position, zone }) {
  const q = new URLSearchParams({
    ville: villeId, age: String(Math.min(age, 5)),
    utm_source: 'papaparfait', utm_medium: 'site', utm_campaign: 'encart_app',
    utm_content: `${gabarit}_${position}_${zone}`, cta_position: 'encart_top',
  });
  return `${LIEN_APP}/?${q.toString()}`;
}

// ─── Rendu ───────────────────────────────────────────────────────────────────

/**
 * Pages qui ne visent pas une ville (zone=france) : les sorties viennent quand
 * même d'une ville (Rennes), et le titre doit le dire (décision de Wassim,
 * 28/12/2026). Le libellé par défaut la nomme déjà ; un `titre` imposé qui
 * l'oublie est précédé de « À Rennes : ».
 */
function titreAvecVille(titre, ville, zone) {
  if (!titre || !zone || zone === ville.id || titre.toLowerCase().includes(ville.nom.toLowerCase())) return titre;
  return `À ${ville.nom} : ${titre}`;
}

/** H2 : `titre` s'il est fourni, sinon le libellé actuel avec la date après une virgule (pas de tiret long). */
export function enteteCompact({ titre, ville, page, dateISO, aujourdhui }) {
  if (titre) return couper(titre, LIMITES.entete);
  const lieuPage = `à ${ville.nom} ${page.titre}`;
  const date = dateISO ? `, ${quand(dateISO, aujourdhui)}` : '';
  const complet = `Le top du moment ${lieuPage}${date}`;
  if (complet.length <= LIMITES.entete) return complet;
  // Trop long pour 2 lignes à 390 px : on garde la date, on lâche « Le top du
  // moment », puis le « ce » devant le jour.
  const court = `À ${ville.nom} ${page.titre}${date}`;
  if (court.length <= LIMITES.entete || !dateISO) return couper(court, LIMITES.entete);
  return couper(`À ${ville.nom} ${page.titre}, ${dateLongue(dateISO)}`, LIMITES.entete);
}

/**
 * Mention de licence sur une ligne : celle de l'app si elle tient, sinon le
 * nom de la source est raccourci et la date de mise à jour toujours gardée
 * (Licence Ouverte : source ET date de dernière mise à jour).
 */
function mentionCompacte(ev) {
  const m = mention(ev);
  if (!m || m.length <= LIMITES.source || !ev.majLe) return couper(m || '', LIMITES.source);
  const [a, mo, j] = ev.majLe.split('-');
  const date = ` · màj ${j}/${mo}/${a}`;
  return `Source : ${couper(ev.source, LIMITES.source - 'Source : '.length - date.length)}${date}`;
}

/** Les tags sur une ligne : des pastilles entières, jamais « Dès 3 ans · À… ». */
function ligneTags(tags) {
  const gardes = [];
  for (const t of tags) {
    if ([...gardes, t].join(' · ').length > LIMITES.tags) return gardes.length ? `${gardes.join(' · ')}…` : couper(t, LIMITES.tags);
    gardes.push(t);
  }
  return gardes.join(' · ');
}

// Les cartes ne portent PAS les classes de l'encart classique (pp-encart-sortie,
// pp-encart-titre…) : le site les cible déjà (marge en !important, enveloppe
// <a> posée par son snippet), ce qui casserait la hauteur fixe.
function carte(sortie, i, lien) {
  return `<li class="pp-encart-c-carte" style="${S.carte(i)}">`
    + `<a class="pp-encart-c-lien" href="${echapper(lien)}" style="${S.lienCarte}">`
    + `<strong class="pp-encart-c-titre" style="${S.titre}">${echapper(couper(sortie.titre, LIMITES.titreSortie))}</strong>`
    + `<span class="pp-encart-c-lieu" style="${S.ligne(14)}">${echapper(couper(sortie.lieu, LIMITES.lieu))}</span>`
    + `<span class="pp-encart-c-tags" style="${S.ligne(13)}">${echapper(ligneTags(sortie.tags))}</span>`
    + `<span class="pp-encart-c-source" style="${S.source}">${echapper(sortie.mentionCourte)}</span>`
    + '</a></li>';
}

function carteSquelette(i) {
  return `<li class="pp-encart-c-carte pp-encart-c-squelette" style="${S.carte(i)}" aria-hidden="true">`
    + `<span style="${S.barre(16, 88, 2)}"></span><span style="${S.barre(16, 62, 6)}"></span>`
    + `<span style="${S.barre(12, 48, 10)}"></span><span style="${S.barre(12, 36, 8)}"></span></li>`;
}

/** Deuxième case quand le top n'a qu'une sortie : même hauteur, renvoie vers l'app. */
function carteSuite(lien) {
  return `<li class="pp-encart-c-carte pp-encart-c-suite" style="${S.carte(1)}">`
    + `<a class="pp-encart-c-lien" href="${echapper(lien)}" style="${S.lienCarte}">`
    + `<span style="${S.suite}">D’autres idées dans l’app, près de chez toi</span></a></li>`;
}

/** Sortie structurée (route JSON et rendu) : ce que le site peut afficher. */
export function sortieCompacte(ev) {
  const lieu = [ev.lieuNom, ev.ville].filter(Boolean).join(', ');
  return {
    titre: String(ev.titre ?? ''),
    lieu: [lieu, ev.horaires].filter(Boolean).join(' · '),
    tags: (ev.raisons || []).filter((r) => PASTILLES.test(r)).slice(0, 3),
    source: mention(ev),
    mentionCourte: mentionCompacte(ev),
  };
}

/**
 * Fragment compact. Fonction pure (aucun appel réseau) : appelable telle quelle
 * depuis un script Node pour le banc de contrôle.
 * @param {object} o
 * @param {'charge'|'chargement'|'vide'} o.etat
 * @param {{id: string, nom: string}} o.ville   une ville de src/villes.js
 * @param {object} o.page          une entrée de PAGES
 * @param {string|null} o.dateISO  date visée par les sorties (null hors saison)
 * @param {string} o.aujourdhui    date du contenu, à Paris (YYYY-MM-DD)
 * @param {number} o.age
 * @param {Array} [o.top]          sorties au format /top ; 2 au plus sont rendues
 * @param {string|null} [o.titre]  H2 imposé par la page (déjà nettoyé)
 * @param {{gabarit: string, position: string, zone: string}} o.utm
 */
export function rendreCompact({ etat, ville, page, dateISO, aujourdhui, age, top = [], titre = null, utm }) {
  if (!ETATS.includes(etat)) throw new Error(`etat inconnu : ${etat}`);
  const lien = lienAppCompact(ville.id, age, utm);
  const h2 = enteteCompact({ titre: titreAvecVille(titre, ville, utm.zone), ville, page, dateISO, aujourdhui });
  let milieu;
  if (etat === 'chargement') {
    milieu = `<ol class="pp-encart-liste pp-encart-c-liste" style="${S.liste}">${carteSquelette(0)}${carteSquelette(1)}</ol>`;
  } else if (etat === 'vide') {
    milieu = `<div class="pp-encart-c-vide" style="${S.vide}"><p style="margin:0;padding:0">Pas encore de sortie repérée ici pour ce jour.</p>`
      + '<p style="margin:4px 0 0;padding:0">L’app en cherche près de chez toi, à l’âge de ton enfant.</p></div>';
  } else {
    const sorties = top.slice(0, 2).map(sortieCompacte);
    milieu = `<ol class="pp-encart-liste pp-encart-c-liste" style="${S.liste}">`
      + sorties.map((s, i) => carte(s, i, lien)).join('')
      + (sorties.length === 1 ? carteSuite(lien) : '')
      + '</ol>';
  }
  return `<section class="pp-encart pp-encart--compact" style="${S.section}" data-pp-format="compact" data-pp-etat="${etat}"`
    + ` data-pp-date="${echapper(aujourdhui)}"${dateISO ? ` data-pp-date-sorties="${echapper(dateISO)}"` : ''}`
    + `${etat === 'chargement' ? ' aria-busy="true"' : ''}>`
    + `<div class="pp-encart-c-corps" style="${S.corps}">`
    + `<h2 class="pp-encart-entete" style="${S.entete(h2.length <= LIMITES.enteteGrand)}">${echapper(h2)}</h2>`
    + milieu
    + `<p class="pp-encart-cta" style="${S.ctaBloc}"><a href="${echapper(lien)}" style="${S.cta}">Voir le top du jour pour mon enfant</a></p>`
    + `<p class="pp-encart-c-note" style="${S.note}">Gratuit, sans compte</p>`
    + '</div></section>';
}

/**
 * Calcule l'encart compact. Même `deps` que calculerEncart. « Aujourd'hui » est
 * pris à Paris. `etat=chargement` ne lit ni les sources ni la surcouche.
 * Vide (top vide ou hors saison) : 200 avec l'état « vide », jamais 204.
 * @returns {Promise<{statut: 400, erreur: string} | {statut: 200, etat, date, dateSorties, html, sorties}>}
 */
export async function calculerEncartCompact(url, env, deps, maintenant = new Date()) {
  const o = lireOptionsCompact(url);
  if (o.erreur) return { statut: 400, erreur: o.erreur };
  const aujourdhui = dateParis(maintenant);
  const dateISO = o.page.date(aujourdhui, o.jour);
  const age = o.page.age ?? AGE_DEFAUT;
  let etat = o.etatDemande;
  let top = [];
  if (!etat) {
    top = dateISO ? await topDuJour(env, deps, { ville: o.ville, page: o.page, dateISO, age }, 2) : [];
    etat = top.length ? 'charge' : 'vide';
  }
  const lien = lienAppCompact(o.ville.id, age, o.utm);
  return {
    statut: 200, etat, date: aujourdhui, dateSorties: dateISO,
    html: rendreCompact({ etat, ville: o.ville, page: o.page, dateISO, aujourdhui, age, top, titre: o.titre, utm: o.utm }),
    sorties: top.slice(0, 2).map((ev) => {
      const { mentionCourte, ...s } = sortieCompacte(ev); // eslint-disable-line no-unused-vars
      return { ...s, lien };
    }),
  };
}

/** max-age d'une réponse compacte : `ttl` au plus (moins son âge), jamais au-delà de minuit à Paris, 1 s au moins. */
export function dureeCacheCompact(maintenant, ttl, ageSecondes = 0) {
  return Math.max(1, Math.min(ttl - ageSecondes, secondesAvantMinuitParis(maintenant)));
}

function fabriquer(r, json, maintenant) {
  const entetes = {
    'X-Encart-Date': r.date,
    'X-Encart-Etat': r.etat,
    ...(r.dateSorties ? { 'X-Encart-Date-Sorties': r.dateSorties } : {}),
    'X-Encart-Calcule': new Date(+maintenant).toISOString(),
    'X-Robots-Tag': 'noindex',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'X-Encart-Date, X-Encart-Etat, X-Encart-Date-Sorties',
  };
  if (json) {
    const corps = { date: r.date, dateSorties: r.dateSorties, etat: r.etat, html: r.html, sorties: r.sorties };
    return new Response(JSON.stringify(corps), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...entetes } });
  }
  return new Response(r.html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ...entetes } });
}

/**
 * Sert /encart?format=compact et /encart.json (index.js → servirEncart).
 * `deps` : celles de calculerEncart + { cacheVersion, isMock, ttl }.
 * Même cache que l'encart classique (caches.default, clé versionnée cv/sv,
 * ?fresh=1), plus le jour de Paris dans la clé ; le Cache-Control est
 * recalculé à chaque service pour ne jamais dépasser minuit.
 */
export async function servirEncartCompact(request, url, env, ctx, deps, json, maintenant = new Date()) {
  const o = lireOptionsCompact(url);
  if (o.erreur) return jsonResponse({ error: o.erreur }, 400, request, env);
  const servir = (r, ageSecondes) => {
    const h = new Headers(r.headers);
    h.set('Cache-Control', `public, max-age=${dureeCacheCompact(maintenant, deps.ttl, ageSecondes)}`);
    if (json) for (const [k, v] of Object.entries(corsHeaders(request, env))) h.set(k, v);
    return new Response(r.body, { status: r.status, headers: h });
  };

  // Gabarit d'attente : statique — ni sources, ni surcouche, ni cache.
  if (o.etatDemande === 'chargement') {
    return servir(fabriquer(await calculerEncartCompact(url, env, deps, maintenant), json, maintenant), 0);
  }

  const surcouche = await deps.lireSurcouche(env);
  const cle = new URL(request.url);
  cle.searchParams.delete('fresh');
  cle.searchParams.set('cv', deps.cacheVersion);
  cle.searchParams.set('sv', String(surcouche.version));
  cle.searchParams.set('jp', dateParis(maintenant)); // jour de Paris : rien d'hier après minuit
  const requeteCle = new Request(cle.toString(), { method: 'GET' });
  const utilisable = url.searchParams.get('fresh') !== '1' && !deps.isMock(env) && typeof caches !== 'undefined' && caches.default;
  if (utilisable) {
    const enCache = await caches.default.match(requeteCle);
    if (enCache) {
      const calcule = Date.parse(enCache.headers.get('X-Encart-Calcule') || '');
      const age = Number.isFinite(calcule) ? Math.max(0, Math.floor((+maintenant - calcule) / 1000)) : 0;
      return servir(enCache, age);
    }
  }
  const r = await calculerEncartCompact(url, env, { ...deps, lireSurcouche: async () => surcouche }, maintenant);
  const reponse = servir(fabriquer(r, json, maintenant), 0);
  if (utilisable && ctx?.waitUntil) ctx.waitUntil(caches.default.put(requeteCle, reponse.clone()));
  return reponse;
}
