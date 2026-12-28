import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import {
  PAGES, calculerEncart, rendre,
  rendreCompact, calculerEncartCompact, servirEncartCompact, lireOptionsCompact, lienAppCompact,
  dateParis, secondesAvantMinuitParis, dureeCacheCompact, couper, HAUTEURS, LIMITES,
} from '../src/encart.js';
import worker from '../src/index.js';

const MARDI = '2026-10-06';

describe('pages : quel jour ?', () => {
  it('week-end, âge, après l\'école, saisons', () => {
    expect(PAGES['ce-week-end'].date(MARDI)).toBe('2026-10-10');
    expect(PAGES['ce-week-end'].date(MARDI, 'dimanche')).toBe('2026-10-11');
    expect(PAGES['ce-week-end'].date('2026-10-10')).toBe('2026-10-10'); // samedi même
    expect(PAGES['2-ans'].date(MARDI)).toBe('2026-10-10');
    expect(PAGES['apres-l-ecole'].date('2026-10-07')).toBe('2026-10-08'); // mercredi → jeudi
    expect(PAGES['vacances-toussaint'].date(MARDI)).toBe('2026-10-17'); // avant : premier samedi de la saison
    expect(PAGES.noel.date('2026-12-26')).toBeNull(); // après : hors saison
  });
});

const evenement = (titre, extra = {}) => ({
  titre, description: 'Spectacle pour les enfants de 2 à 6 ans.', motsCles: [], dateDebut: '2026-10-10', dateFin: '2026-10-10',
  creneaux: [], lat: 48.11, lon: -1.68, lieuNom: 'Salle', ville: 'Rennes', ...extra,
});

function deps(evenements) {
  return {
    lireParams: (u) => ({ lat: 48.1173, lon: -1.6778, rayonKm: 40, dateISO: u.searchParams.get('date') }),
    chargerSources: async () => ({ evenements, meteo: { pluie: false } }),
    lireSurcouche: async () => ({}),
    appliquerSurcouche: (e) => e,
  };
}

describe('calculerEncart', () => {
  it('rend le top, avec le bouton vers l\'app sur la bonne ville et le bon âge', async () => {
    const url = new URL('https://w/encart?ville=rennes&page=2-ans');
    const r = await calculerEncart(url, {}, deps([evenement('Marionnettes <b>du samedi</b>', { source: 'DATAtourisme', majLe: '2026-10-01' })]), MARDI);
    expect(r.statut).toBe(200);
    expect(r.html).toContain('Le top du moment à Rennes avec un enfant de 2 ans — ce samedi 10 octobre');
    expect(r.html).toContain('Marionnettes &lt;b&gt;du samedi&lt;/b&gt;'); // échappé
    expect(r.html).toContain('?ville=rennes&amp;age=2');
    expect(r.html).toContain('Source : DATAtourisme, mise à jour le 01/10/2026');
  });

  it('titre : « ce samedi » dans la semaine, le jour même ou plus loin sans « ce »', () => {
    const titre = (dateISO, aujourdhui) => rendre({ ville: { id: 'lille', nom: 'Lille' }, page: PAGES.bebe, dateISO, aujourdhui, age: 0, top: [evenement('A')] });
    expect(titre('2026-10-17', '2026-10-12')).toContain('avec un bébé — ce samedi 17 octobre');
    expect(titre('2026-10-17', '2026-10-17')).toContain('avec un bébé — samedi 17 octobre');
    expect(titre('2026-11-28', '2026-10-12')).toContain('avec un bébé — samedi 28 novembre');
  });

  it('gratuit : ne garde que les sorties gratuites ; rien → 204', async () => {
    const url = new URL('https://w/encart?ville=rennes&page=gratuit');
    expect((await calculerEncart(url, {}, deps([evenement('Payant')]), MARDI)).statut).toBe(204);
    const r = await calculerEncart(url, {}, deps([evenement('Payant'), evenement('Libre', { gratuit: true })]), MARDI);
    expect(r.html).toContain('Libre');
    expect(r.html).not.toContain('Payant');
  });

  it('hors saison : 204 ; ville ou page inconnue : 400', async () => {
    expect((await calculerEncart(new URL('https://w/encart?ville=rennes&page=noel'), {}, deps([]), '2026-12-26')).statut).toBe(204);
    expect((await calculerEncart(new URL('https://w/encart?ville=lyon&page=gratuit'), {}, deps([]), MARDI)).statut).toBe(400);
    expect((await calculerEncart(new URL('https://w/encart?ville=rennes&page=x'), {}, deps([]), MARDI)).statut).toBe(400);
  });

  it('le rendu tient sans feuille de style (une section, une liste ordonnée)', () => {
    const html = rendre({ ville: { id: 'paris', nom: 'Paris' }, page: PAGES.gratuit, dateISO: '2026-10-10', age: 3, top: [evenement('A')] });
    expect(html.startsWith('<section class="pp-encart"')).toBe(true);
    expect(html).toContain('<ol class="pp-encart-liste"');
  });
});

// ─── Non-régression de l'encart classique (sans format=compact) ──────────────
// Empreintes SHA-256 du HTML rendu par la version d'avant la variante compacte
// (git HEAD 96dc72a, src/encart.js), sur ces mêmes entrées fixes. Une seule
// différence d'octet (libellé, tiret long, lien, style) fait échouer le test.

const sha = (s) => createHash('sha256').update(s).digest('hex');

describe('encart classique : identique à l’octet près', () => {
  it('rendre() : deux sorties (échappement, tags, mentions) et une sortie nue', () => {
    const a = rendre({
      ville: { id: 'rennes', nom: 'Rennes' }, page: PAGES['quand-il-pleut'], dateISO: '2026-10-10', aujourdhui: '2026-10-06', age: 3,
      top: [
        { titre: 'Conte "Loup" & <compagnie>', lieuNom: 'Les Champs Libres', ville: 'Rennes', horaires: '10h30', raisons: ['Dès 2 ans', 'Gratuit', 'À 3 km', 'À l’abri s’il pleut'], source: 'DATAtourisme', majLe: '2026-10-01' },
        { titre: 'Atelier', ville: 'Cesson', raisons: [], source: 'Que faire à Paris (Ville de Paris)' },
      ],
    });
    expect(a.length).toBe(1577);
    expect(sha(a)).toBe('43546d2207c1975bd68e9c997b706cc2456db4cb05c6c37a4ce8ae14b991cb6b');
    const b = rendre({ ville: { id: 'paris', nom: 'Paris' }, page: PAGES['6-10-ans'], dateISO: '2026-11-28', aujourdhui: '2026-10-12', age: 7, top: [{ titre: 'A' }] });
    expect(sha(b)).toBe('5cd378a26b4a0e620652522741d62263599bb0940d79e1d7176165a5c35001ff');
    // Repères lisibles de ce qui ne doit pas bouger.
    expect(a).toContain('quand il pleut — ce samedi 10 octobre</h2>');
    expect(a).toContain('href="https://papa-parfait-web.loumiwassim.workers.dev/?ville=rennes&amp;age=3"');
    expect(a).not.toContain('utm_');
  });

  it('calculerEncart() : même HTML de bout en bout, mêmes 204', async () => {
    const r = await calculerEncart(new URL('https://w/encart?ville=rennes&page=2-ans'), {},
      deps([evenement('Marionnettes <b>du samedi</b>', { source: 'DATAtourisme', majLe: '2026-10-01' }), evenement('Cirque', { gratuit: true })]), MARDI);
    expect(r.statut).toBe(200);
    expect(sha(r.html)).toBe('f0c914fe718d05a3fc0a3c6d576ca07ade416c9c2b555392f8cf5a9dabe33dd7');
    expect(await calculerEncart(new URL('https://w/encart?ville=rennes&page=gratuit'), {}, deps([evenement('Payant')]), MARDI)).toEqual({ statut: 204 });
    expect(await calculerEncart(new URL('https://w/encart?ville=rennes&page=noel'), {}, deps([]), '2026-12-26')).toEqual({ statut: 204 });
  });

  it('les nouveaux paramètres sont ignorés sans format=compact', async () => {
    const u = 'https://w/encart?ville=rennes&page=2-ans&titre=X&gabarit=noel&position=h1&zone=france&etat=chargement';
    const r = await calculerEncart(new URL(u), {}, deps([evenement('Marionnettes <b>du samedi</b>', { source: 'DATAtourisme', majLe: '2026-10-01' }), evenement('Cirque', { gratuit: true })]), MARDI);
    expect(sha(r.html)).toBe('f0c914fe718d05a3fc0a3c6d576ca07ade416c9c2b555392f8cf5a9dabe33dd7');
  });
});

// ─── Variante compacte ──────────────────────────────────────────────────────

const RENNES = { id: 'rennes', nom: 'Rennes' };
const UTM = { gabarit: 'noel', position: 'h1', zone: 'rennes' };
const sortie = (titre, extra = {}) => ({ titre, lieuNom: 'Les Champs Libres', ville: 'Rennes', horaires: '10h30', raisons: ['Dès 2 ans', 'Gratuit', 'À l’abri s’il pleut'], source: 'DATAtourisme', majLe: '2026-10-01', ...extra });
const compact = (o = {}) => rendreCompact({ etat: 'charge', ville: RENNES, page: PAGES.noel, dateISO: '2026-12-05', aujourdhui: '2026-12-01', age: 3, top: [sortie('Marionnettes'), sortie('Cirque')], utm: UTM, ...o });
/** Hauteurs fixes posées le long du gabarit : corps, H2, liste (ou vide), cartes, bouton, note. */
const gabarit = (html) => {
  const h = (re) => (html.match(re) || [])[1];
  return {
    corps: h(/class="pp-encart-c-corps" style="height:(\d+)px;overflow:hidden"/),
    h2: h(/<h2 class="pp-encart-entete" style="[^"]*height:(\d+)px;overflow:hidden/),
    milieu: h(/class="pp-encart-(?:liste pp-encart-c-liste|c-vide)" style="margin:10px 0 0;[^"]*height:(\d+)px;overflow:hidden/),
    cartes: [...html.matchAll(/<li class="[^"]*pp-encart-c-carte[^"]*" style="[^"]*height:(\d+)px;overflow:hidden/g)].map((m) => m[1]),
    cta: h(/class="pp-encart-cta" style="margin:12px 0 0;padding:0;height:(\d+)px"/),
    note: h(/class="pp-encart-c-note" style="margin:6px 0 0;padding:0;height:(\d+)px;overflow:hidden/),
  };
};

describe('compact : contenu', () => {
  it('2 sorties au plus, titre borné à 2 lignes, lieu et tags sur une ligne avec « … »', () => {
    const long = 'Spectacle de marionnettes géantes et de contes de Noël venus du Grand Nord, avec goûter offert aux enfants';
    const html = compact({ top: [sortie(long, { lieuNom: 'Centre culturel de la Belle Rivière de la Vilaine', ville: 'Saint-Jacques-de-la-Lande' }), sortie('B'), sortie('C')] });
    expect(html.match(/pp-encart-c-titre/g)).toHaveLength(2);
    expect(html).not.toContain('>C</strong>');
    const titre = html.match(/pp-encart-c-titre" style="([^"]*)">([^<]*)</);
    expect(titre[1]).toContain('height:40px;overflow:hidden;font-size:16px;line-height:20px'); // 2 × 20 px
    expect(titre[2].length).toBeLessThanOrEqual(LIMITES.titreSortie);
    expect(titre[2].endsWith('…')).toBe(true);
    const lieu = html.match(/pp-encart-c-lieu" style="([^"]*)">([^<]*)</);
    expect(lieu[1]).toContain('height:18px;overflow:hidden;white-space:nowrap');
    expect(lieu[2].length).toBeLessThanOrEqual(LIMITES.lieu);
    expect(lieu[2].endsWith('…')).toBe(true);
    const tags = html.match(/pp-encart-c-tags" style="([^"]*)">([^<]*)</);
    expect(tags[1]).toContain('white-space:nowrap');
    expect(tags[2]).toBe('Dès 2 ans · Gratuit · À l’abri s’il pleut');
    expect(html).toContain('>Source : DATAtourisme, mise à jour le 01/10/2026</span>'); // mention de licence gardée
    // Source au nom long : raccourcie, la date de mise à jour reste.
    const m = compact({ top: [sortie('A', { source: 'Office de tourisme de Rennes Métropole (OpenAgenda)' })] }).match(/pp-encart-c-source" style="[^"]*">([^<]*)</)[1];
    expect(m.length).toBeLessThanOrEqual(LIMITES.source);
    expect(m).toMatch(/^Source : Office de tourisme.*… · màj 01\/10\/2026$/);
  });

  it('couper() : frontière de mot, jamais plus que max', () => {
    expect(couper('court', 10)).toBe('court');
    expect(couper('un deux trois quatre cinq', 16)).toBe('un deux trois…');
    expect(couper('anticonstitutionnellement', 10)).toBe('anticonst…');
    expect(couper('a, b, c, d, e, f, g', 8).length).toBeLessThanOrEqual(8);
  });

  it('un seul bouton « Voir le top du jour pour mon enfant », « Gratuit, sans compte » dessous', () => {
    for (const etat of ['charge', 'chargement', 'vide']) {
      const html = compact({ etat });
      expect(html.match(/Voir le top du jour pour mon enfant/g)).toHaveLength(1);
      expect(html.indexOf('Gratuit, sans compte')).toBeGreaterThan(html.indexOf('Voir le top du jour'));
    }
  });

  it('H2 : sans titre, libellé actuel avec une virgule au lieu du tiret long', () => {
    expect(compact()).toContain('>Le top du moment à Rennes pour Noël, ce samedi 5 décembre</h2>');
    expect(compact()).not.toContain('—');
    // Hors saison : pas de date.
    expect(compact({ etat: 'vide', dateISO: null })).toContain('>Le top du moment à Rennes pour Noël</h2>');
    // Trop long pour 2 lignes : on garde la date.
    const long = compact({ ville: { id: 'stnazaire', nom: 'Saint-Nazaire' }, page: PAGES['vacances-toussaint'], dateISO: '2026-10-17', aujourdhui: '2026-10-12' });
    expect(long).toContain('>À Saint-Nazaire pendant les vacances de la Toussaint, samedi 17 octobre</h2>');
  });

  it('H2 : paramètre titre échappé et borné ; petite taille au-delà de 56 caractères', () => {
    const o = lireOptionsCompact(new URL(`https://w/encart?ville=rennes&page=noel&format=compact&titre=${encodeURIComponent('<script>alert(1)</script>\u0007 Noël "à" Rennes')}`));
    const html = compact({ titre: o.titre });
    expect(html).toContain('>&lt;script&gt;alert(1)&lt;/script&gt; Noël &quot;à&quot; Rennes</h2>');
    const tresLong = lireOptionsCompact(new URL(`https://w/encart?ville=rennes&page=noel&titre=${'mot '.repeat(300)}`)).titre;
    expect(tresLong.length).toBeLessThanOrEqual(LIMITES.titreParam);
    const h2 = compact({ titre: tresLong }).match(/<h2[^>]*style="([^"]*)">([^<]*)</);
    expect(h2[2].length).toBeLessThanOrEqual(LIMITES.entete);
    expect(h2[1]).toContain('font-size:15px;line-height:20px');
    expect(compact({ titre: 'Le top de Noël' }).match(/<h2[^>]*style="([^"]*)"/)[1]).toContain('font-size:18px;line-height:22px');
  });
});

describe('compact : hauteur fixe dans les 3 états', () => {
  const attendu = { corps: '326', h2: '44', milieu: '192', cta: '44', note: '18' };
  it('chargé (2 sorties, 1 sortie, titres courts ou très longs), chargement, vide : même gabarit', () => {
    const cas = {
      deux: compact(),
      une: compact({ top: [sortie('A')] }),
      longs: compact({ top: [sortie('x'.repeat(300)), sortie('y '.repeat(200))], titre: 'z'.repeat(80) }),
      chargement: compact({ etat: 'chargement', top: [] }),
      vide: compact({ etat: 'vide', top: [] }),
    };
    for (const [nom, html] of Object.entries(cas)) {
      const g = gabarit(html);
      expect({ nom, ...g, cartes: undefined }).toEqual({ nom, ...attendu, cartes: undefined });
      if (nom !== 'vide') expect(g.cartes).toEqual(['92', '92']); // 1 sortie : la 2e case renvoie vers l'app
    }
    expect(cas.une).toContain('pp-encart-c-suite');
    // La somme tient dans le corps : 44 + 10 + 192 + 12 + 44 + 6 + 18.
    expect(44 + 10 + 192 + 12 + 44 + 6 + 18).toBe(HAUTEURS.corps);
    expect(2 * HAUTEURS.carte + HAUTEURS.ecartCartes).toBe(HAUTEURS.liste);
  });

  it('chargement : squelette aria-busy, sans sortie ; vide : message court', () => {
    const c = compact({ etat: 'chargement', top: [] });
    expect(c).toContain('aria-busy="true"');
    expect(c).toContain('data-pp-etat="chargement"');
    expect(c).not.toContain('pp-encart-c-titre');
    const v = compact({ etat: 'vide', top: [] });
    expect(v).toContain('data-pp-etat="vide"');
    expect(v).toContain('Pas encore de sortie repérée ici pour ce jour.');
    expect(v).not.toContain('aria-busy');
  });

  it('date du contenu dans le HTML', () => {
    expect(compact()).toContain('data-pp-date="2026-12-01" data-pp-date-sorties="2026-12-05"');
  });
});

describe('compact : cohabitation avec le CSS du site', () => {
  const ville = { id: 'rennes', nom: 'Rennes' };
  const rendu = (raisons) => rendreCompact({
    etat: 'charge', ville, page: PAGES['ce-week-end'], dateISO: '2026-12-05', aujourdhui: '2026-12-01', age: 3,
    utm: { gabarit: 'ville', position: 'h1', zone: 'rennes' },
    top: [{ titre: 'A', ville: 'Rennes', raisons }, { titre: 'B', ville: 'Rennes', raisons: [] }],
  });

  it('les cartes ne portent aucune classe de l’encart classique (le site les cible déjà)', () => {
    expect(rendu(['Gratuit'])).not.toMatch(/pp-encart-(sortie|titre|infos|tags|source)[ "]/);
  });

  it('les tags sont coupés sur une pastille entière', () => {
    const html = rendu(['Pensé pour les enfants', 'Dès 3 ans', 'À l’abri s’il pleut']);
    expect(html).toContain('>Pensé pour les enfants · Dès 3 ans…</span>');
  });
});

describe('compact : pages France (zone différente de la ville)', () => {
  const h2 = (titre, zone) => rendreCompact({
    etat: 'vide', ville: { id: 'rennes', nom: 'Rennes' }, page: PAGES['ce-week-end'], dateISO: '2026-12-05',
    aujourdhui: '2026-12-01', age: 3, titre, utm: { gabarit: 'pilier', position: 'h1', zone },
  }).match(/<h2[^>]*>(.*?)<\/h2>/)[1];

  it('le titre nomme toujours la ville des sorties', () => {
    expect(h2(null, 'france')).toBe('Le top du moment à Rennes ce week-end, ce samedi 5 décembre');
    expect(h2('Nos idées du week-end', 'france')).toBe('À Rennes : Nos idées du week-end');
    expect(h2('Que faire à Rennes ?', 'france')).toBe('Que faire à Rennes ?');
    expect(h2('Nos idées du week-end', 'rennes')).toBe('Nos idées du week-end');
  });
});

describe('compact : liens vers l’app', () => {
  const href = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  it('bouton ET cartes portent ville, âge et les UTM', () => {
    const liens = href(compact());
    expect(liens).toHaveLength(3); // 2 cartes + 1 bouton
    for (const l of liens) {
      const u = new URL(l);
      expect(u.origin).toBe('https://papa-parfait-web.loumiwassim.workers.dev');
      expect(Object.fromEntries(u.searchParams)).toEqual({
        ville: 'rennes', age: '3', utm_source: 'papaparfait', utm_medium: 'site', utm_campaign: 'encart_app',
        utm_content: 'noel_h1_rennes', cta_position: 'encart_top',
      });
    }
  });

  it('les 4 utm_content attendus', () => {
    const cas = [
      ['ville=rennes&page=noel&gabarit=noel&position=h1', 'noel_h1_rennes'],
      ['ville=rennes&page=aujourd-hui&gabarit=ville&position=h1', 'ville_h1_rennes'],
      ['ville=rennes&page=ce-week-end&gabarit=pilier&position=intro&zone=france', 'pilier_intro_france'],
      ['ville=rennes&page=ce-week-end&gabarit=pilier&position=fin&zone=france', 'pilier_fin_france'],
    ];
    for (const [q, attendu] of cas) {
      const o = lireOptionsCompact(new URL(`https://w/encart?format=compact&${q}`));
      const u = new URL(lienAppCompact(o.ville.id, 3, o.utm));
      expect(u.searchParams.get('utm_content')).toBe(attendu);
      expect(u.searchParams.get('ville')).toBe('rennes'); // le top reste calculé sur une vraie ville
    }
  });

  it('défauts : gabarit = page, position = h1, zone = ville ; âge 6-10 ans → 5', () => {
    const o = lireOptionsCompact(new URL('https://w/encart?ville=nantes&page=6-10-ans&format=compact'));
    expect(o.utm).toEqual({ gabarit: '6-10-ans', position: 'h1', zone: 'nantes' });
    expect(new URL(lienAppCompact('nantes', 7, o.utm)).searchParams.get('age')).toBe('5');
  });

  it('validation stricte : minuscules, chiffres, tirets', () => {
    const erreur = (q) => lireOptionsCompact(new URL(`https://w/encart?ville=rennes&page=noel&${q}`)).erreur;
    expect(erreur('gabarit=Noel')).toBe('gabarit_invalide');
    expect(erreur('gabarit=noel_h1')).toBe('gabarit_invalide');
    expect(erreur('position=h%201')).toBe('position_invalide');
    expect(erreur('zone=-france')).toBe('zone_invalide');
    expect(erreur('zone=fr--ance')).toBe('zone_invalide');
    expect(erreur(`zone=${'a'.repeat(31)}`)).toBe('zone_invalide');
    expect(erreur('zone=%C3%A9')).toBe('zone_invalide');
    expect(erreur('etat=charge')).toBe('etat_invalide');
    expect(erreur('gabarit=pilier-2&position=fin&zone=france')).toBeUndefined();
    expect(lireOptionsCompact(new URL('https://w/encart?ville=lyon&page=noel')).erreur).toBe('ville_inconnue');
    expect(lireOptionsCompact(new URL('https://w/encart?ville=rennes&page=x')).erreur).toBe('page_inconnue');
  });
});

// Ce que wp_kses_post laisse passer (WordPress 7.1, wp-includes/kses.php :
// liste `safe_style_css` de safecss_filter_attr, $allowedposttags et
// _wp_add_global_attributes — relu le 18/11/2026 ; papaparfait.fr annonce 7.1.4).
const KSES_CSS = new Set(['border', 'border-radius', 'padding', 'margin', 'background-color', 'color', 'font-size', 'line-height',
  'text-align', 'height', 'overflow', 'font-family', 'font-weight', 'list-style-type', 'border-top', 'display', 'text-decoration',
  'white-space', 'opacity', 'flex-direction', 'justify-content', 'width']);
const KSES_BALISES = new Set(['section', 'div', 'h2', 'ol', 'li', 'a', 'strong', 'span', 'p']);
const KSES_ATTRIBUTS = /^(class|style|href|aria-hidden|data-[a-z0-9_-]+)$/;

describe('compact : survit à wp_kses_post', () => {
  for (const etat of ['charge', 'chargement', 'vide']) {
    it(`état ${etat} : balises, attributs et propriétés CSS autorisés`, () => {
      const html = compact({ etat, top: etat === 'charge' ? [sortie('A')] : [] });
      expect(html).not.toMatch(/<script|<style|javascript:/i);
      const ouvrantes = [...html.matchAll(/<([a-z0-9]+)((?:\s+[a-z-]+="[^"]*")*)\s*>/g)];
      expect(ouvrantes.length).toBe(html.match(/<[a-z]/g).length); // toutes les balises sont lues
      expect(ouvrantes.length).toBeGreaterThan(8);
      for (const [, balise, attrs] of ouvrantes) {
        expect(KSES_BALISES.has(balise), balise).toBe(true);
        for (const [, nom, valeur] of attrs.matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
          if (nom === 'aria-busy') continue; // retiré par kses : voir CONTRAT.md
          expect(nom, `${balise}[${nom}]`).toMatch(KSES_ATTRIBUTS);
          if (nom !== 'style') continue;
          for (const regle of valeur.split(';')) {
            const [prop, val] = regle.split(/:(.*)/s);
            expect(KSES_CSS.has(prop.trim()), prop).toBe(true);
            // safecss_filter_attr rejette une règle contenant \ ( & } = ou /*.
            expect(val, regle).not.toMatch(/[\\(&=}]|\/\*/);
          }
        }
      }
    });
  }
});

describe('heure de Paris et cache jusqu’à minuit', () => {
  it('date de Paris, pas d’UTC', () => {
    expect(dateParis(new Date('2026-11-18T22:30:00Z'))).toBe('2026-11-18'); // 23 h 30 l'hiver
    expect(dateParis(new Date('2026-11-18T23:30:00Z'))).toBe('2026-11-19'); // 0 h 30 : déjà demain
    expect(dateParis(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02'); // 0 h 30 l'été
  });

  it('secondes jusqu’à minuit, heure d’hiver, d’été, et nuits de changement d’heure', () => {
    expect(secondesAvantMinuitParis(new Date('2026-11-18T22:30:00Z'))).toBe(1800);
    expect(secondesAvantMinuitParis(new Date('2026-07-01T21:30:00Z'))).toBe(1800);
    expect(secondesAvantMinuitParis(new Date('2026-11-18T23:00:00Z'))).toBe(86400); // minuit pile : la journée entière
    expect(secondesAvantMinuitParis(new Date('2026-07-01T21:59:59.500Z'))).toBe(1); // jamais 0
    expect(secondesAvantMinuitParis(new Date('2026-10-24T22:30:00Z'))).toBe(88200); // 25 octobre 2026 : journée de 25 h
    expect(secondesAvantMinuitParis(new Date('2027-03-27T23:30:00Z'))).toBe(81000); // 28 mars 2027 : journée de 23 h
    for (let h = 0; h < 48; h += 0.25) {
      const s = secondesAvantMinuitParis(new Date(Date.UTC(2026, 9, 24) + h * 3600e3));
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(25 * 3600);
    }
  });

  it('max-age : 3 h au plus, jamais au-delà de minuit, jamais ≤ 0', () => {
    expect(dureeCacheCompact(new Date('2026-11-18T10:00:00Z'), 10800)).toBe(10800);
    expect(dureeCacheCompact(new Date('2026-11-18T22:30:00Z'), 10800)).toBe(1800);
    expect(dureeCacheCompact(new Date('2026-11-18T10:00:00Z'), 10800, 10000)).toBe(800);
    expect(dureeCacheCompact(new Date('2026-11-18T10:00:00Z'), 10800, 20000)).toBe(1);
  });

  it('calculerEncartCompact : « aujourd’hui » à Paris (0 h 30 le samedi = samedi, pas vendredi)', async () => {
    const maintenant = new Date('2026-10-09T22:30:00Z'); // samedi 10 octobre, 0 h 30 à Paris
    const r = await calculerEncartCompact(new URL('https://w/encart?ville=rennes&page=aujourd-hui&format=compact'), {}, deps([evenement('A')]), maintenant);
    expect(r).toMatchObject({ statut: 200, etat: 'charge', date: '2026-10-10', dateSorties: '2026-10-10' });
    expect(r.html).toContain('data-pp-date="2026-10-10"');
  });

  it('vide → 200 « vide » (top vide ou hors saison), jamais 204', async () => {
    const u = (p) => new URL(`https://w/encart?ville=rennes&page=${p}&format=compact`);
    expect((await calculerEncartCompact(u('gratuit'), {}, deps([evenement('Payant')]), new Date('2026-10-06T10:00:00Z'))).etat).toBe('vide');
    const hors = await calculerEncartCompact(u('noel'), {}, deps([]), new Date('2026-12-26T10:00:00Z'));
    expect(hors).toMatchObject({ statut: 200, etat: 'vide', dateSorties: null, sorties: [] });
  });
});

describe('servirEncartCompact : en-têtes, cache, JSON', () => {
  afterEach(() => vi.unstubAllGlobals());
  const depsServeur = (evenements, compteur) => ({
    ...deps(evenements),
    chargerSources: async () => { compteur.sources += 1; return { evenements, meteo: { pluie: false } }; },
    lireSurcouche: async () => { compteur.surcouche += 1; return { version: 4 }; },
    cacheVersion: 'test', isMock: () => false, ttl: 10800,
  });
  const fauxCache = () => {
    const m = new Map();
    vi.stubGlobal('caches', { default: { match: async (r) => m.get(r.url)?.clone(), put: async (r, rep) => { m.set(r.url, rep); } } });
    return m;
  };
  const attente = [];
  const ctx = { waitUntil: (p) => attente.push(p) };

  it('HTML : 200, Cache-Control jusqu’à minuit, date du contenu, puis service depuis le cache avec max-age recalculé', async () => {
    const m = fauxCache();
    const n = { sources: 0, surcouche: 0 };
    const url = 'https://w/encart?ville=rennes&page=aujourd-hui&format=compact';
    const r1 = await servirEncartCompact(new Request(url), new URL(url), {}, ctx, depsServeur([evenement('A')], n), false, new Date('2026-10-10T19:00:00Z'));
    await Promise.all(attente);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(r1.headers.get('Cache-Control')).toBe('public, max-age=10800'); // 21 h à Paris : 3 h pile
    expect(r1.headers.get('X-Encart-Date')).toBe('2026-10-10');
    expect(r1.headers.get('X-Encart-Etat')).toBe('charge');
    expect([...m.keys()][0]).toContain('cv=test&sv=4&jp=2026-10-10');
    const r2 = await servirEncartCompact(new Request(url), new URL(url), {}, ctx, depsServeur([evenement('A')], n), false, new Date('2026-10-10T21:30:00Z'));
    expect(n.sources).toBe(1); // servi depuis le cache
    expect(r2.headers.get('Cache-Control')).toBe('public, max-age=1800'); // 23 h 30 : jusqu'à minuit seulement
    expect(await r2.text()).toBe(await r1.clone().text());
  });

  it('etat=chargement : statique, ni sources ni surcouche', async () => {
    fauxCache();
    const n = { sources: 0, surcouche: 0 };
    const url = 'https://w/encart?ville=rennes&page=noel&format=compact&etat=chargement&gabarit=noel';
    const r = await servirEncartCompact(new Request(url), new URL(url), {}, ctx, depsServeur([], n), false, new Date('2026-12-01T10:00:00Z'));
    expect(n).toEqual({ sources: 0, surcouche: 0 });
    expect(r.headers.get('X-Encart-Etat')).toBe('chargement');
    expect(await r.text()).toContain('aria-busy="true"');
  });

  it('JSON : date, état, html, sorties structurées, CORS du worker', async () => {
    fauxCache();
    const n = { sources: 0, surcouche: 0 };
    const url = 'https://w/encart.json?ville=rennes&page=aujourd-hui&gabarit=ville';
    const req = new Request(url, { headers: { Origin: 'https://papaparfait.fr' } });
    const r = await servirEncartCompact(req, new URL(url), { ALLOWED_ORIGINS: '*' }, ctx, depsServeur([evenement('A', { source: 'DATAtourisme' })], n), true, new Date('2026-10-10T08:00:00Z'));
    expect(r.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(r.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(r.headers.get('Vary')).toBe('Origin');
    const b = await r.json();
    expect(b).toMatchObject({ date: '2026-10-10', dateSorties: '2026-10-10', etat: 'charge' });
    expect(b.html.startsWith('<section class="pp-encart pp-encart--compact"')).toBe(true);
    expect(b.sorties[0]).toMatchObject({ titre: 'A', lieu: 'Salle, Rennes', source: 'Source : DATAtourisme' });
    expect(new URL(b.sorties[0].lien).searchParams.get('utm_content')).toBe('ville_h1_rennes');
  });

  it('paramètre invalide : 400 JSON', async () => {
    const url = 'https://w/encart?ville=rennes&page=noel&format=compact&gabarit=NOEL';
    const r = await servirEncartCompact(new Request(url), new URL(url), {}, ctx, depsServeur([], { sources: 0, surcouche: 0 }), false);
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'gabarit_invalide' });
  });
});

describe('routage du worker (mode mock)', () => {
  const env = { MOCK_MODE: 'true', ALLOWED_ORIGINS: '*' };
  const appel = (p) => worker.fetch(new Request(`https://on-sort-poc.test${p}`), env, { waitUntil() {} });
  it('/encart?format=compact et /encart.json répondent 200 ; l’encart classique reste en place', async () => {
    const c = await appel('/encart?ville=rennes&page=aujourd-hui&format=compact');
    expect(c.status).toBe(200);
    expect(['charge', 'vide']).toContain(c.headers.get('X-Encart-Etat'));
    expect(await c.text()).toContain('pp-encart--compact');
    const j = await appel('/encart.json?ville=rennes&page=aujourd-hui');
    expect(j.status).toBe(200);
    expect(Object.keys(await j.json())).toEqual(['date', 'dateSorties', 'etat', 'html', 'sorties']);
    expect((await appel('/encart.json?ville=lyon&page=noel')).status).toBe(400);
    const classique = await appel('/encart?ville=rennes&page=aujourd-hui');
    expect([200, 204]).toContain(classique.status);
    // 3 h au plus, et jamais au-delà de minuit à Paris (lot 3, 17/12/2026).
    expect(classique.headers.get('Cache-Control')).toMatch(/^public, max-age=\d+$/);
    expect(Number(classique.headers.get('Cache-Control').split('=')[1])).toBeLessThanOrEqual(10800);
    expect(classique.headers.get('X-Encart-Date')).toBeNull();
  });
});
