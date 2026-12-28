import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { recevoirUsage, lireUsage, purgerUsage, etiquette, jourParis, lundiDe, COMBINAISONS_MAX } from '../src/usage.js';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
const SCHEMA = readFileSync(new URL('../schema-usage.sql', import.meta.url), 'utf8');
const APP = 'https://papa-parfait-web.loumiwassim.workers.dev';
const CTX = { waitUntil: () => {} };

/** Vraie base SQLite derrière l'interface D1 utilisée par le code. */
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const prepare = (sql) => {
    const st = db.prepare(sql);
    let v = [];
    return {
      bind(...x) { v = x; return this; },
      run: async () => ({ meta: { changes: Number(st.run(...v).changes) } }),
      first: async () => st.get(...v),
      all: async () => ({ results: st.all(...v) }),
    };
  };
  return { db, prepare, batch: (l) => Promise.all(l.map((s) => s.all())), lignes: () => db.prepare('SELECT * FROM usage_jour').all() };
}
const envDe = (USAGE, extra = {}) => ({ USAGE, ORIGINES_USAGE: APP, ALLOWED_ORIGINS: '*', ...extra });
const req = (corps, entetes = {}) => new Request('https://w.test/usage', {
  method: 'POST',
  headers: { Origin: APP, 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/604.1', 'CF-Connecting-IP': '203.0.113.9', ...entetes },
  body: typeof corps === 'string' ? corps : JSON.stringify(corps),
});
const LIEN = { source: 'papaparfait', support: 'site', campagne: 'encart_app', contenu: 'ville_h1_rennes' };

let base;
beforeEach(() => { base = d1(); });
afterEach(() => vi.restoreAllMocks());

describe('POST /usage', () => {
  it('additionne dans un seul total par jour, ville et provenance', async () => {
    const env = envDe(base);
    for (let i = 0; i < 3; i += 1) await recevoirUsage(req({ evt: 'app_ouverte', ville: 'rennes', provenance: LIEN }), env);
    await recevoirUsage(req({ evt: 'app_ouverte', ville: 'nantes' }), env);
    expect(base.lignes().map((l) => [l.ville, l.source, l.n]).sort()).toEqual([['nantes', '', 1], ['rennes', 'papaparfait', 3]]);
  });

  it('n’enregistre que les colonnes prévues, même si l’appel en contient d’autres', async () => {
    await recevoirUsage(req({
      evt: 'compte_cree', ville: 'rennes', prenom: 'Zoé', email: 'papa@exemple.fr', lat: 48.11, id: 'abc-123', naissance: '2023-04-01', age: 3,
    }), envDe(base));
    const [l] = base.lignes();
    expect(Object.keys(l)).toEqual(['jour', 'evt', 'ville', 'source', 'support', 'campagne', 'contenu', 'robot', 'n']);
    expect(JSON.stringify(l)).not.toMatch(/Zo|exemple|48\.11|abc-123|2023|203\.0\.113/);
  });

  it('écarte e-mails et téléphones glissés dans un lien, et les villes inconnues', async () => {
    expect(etiquette('papa@exemple.fr')).toBe('autre');
    expect(etiquette('06 12 34 56 78')).toBe('autre');
    expect(etiquette('33612345678')).toBe('autre');
    expect(etiquette('Noël 2026')).toBe('noel-2026');
    expect(etiquette('ville_h1_rennes')).toBe('ville_h1_rennes');
    expect(etiquette({ a: 1 })).toBe('');
    await recevoirUsage(req({ evt: 'app_ouverte', ville: '12 rue des Lilas' }), envDe(base));
    expect(base.lignes()[0].ville).toBe('');
  });

  it('compte les robots à part, sans détail', async () => {
    const env = envDe(base);
    await recevoirUsage(req({ evt: 'app_ouverte', ville: 'rennes', provenance: LIEN }, { 'User-Agent': 'Googlebot/2.1' }), env);
    await recevoirUsage(req({ evt: 'app_ouverte', ville: 'rennes', robot: true }), env);
    const u = await lireUsage(env, 7);
    expect(u.totaux.app_ouverte).toBe(0);
    expect(u.robots.app_ouverte).toBe(2);
    expect(base.lignes()).toHaveLength(1);
  });

  it('refuse un autre site, un événement inconnu et un corps trop gros', async () => {
    const env = envDe(base);
    expect((await recevoirUsage(req({ evt: 'app_ouverte' }, { Origin: 'https://ailleurs.test' }), env)).status).toBe(403);
    for (const c of [{ evt: 'autre' }, 'pas du json', 'null']) expect((await recevoirUsage(req(c), env)).status).toBe(400);
    expect((await recevoirUsage(req({ evt: 'app_ouverte', x: 'a'.repeat(3000) }), env)).status).toBe(413);
    expect(base.lignes()).toHaveLength(0);
  });

  it('plafonne les combinaisons d’un jour sans perdre le compte', async () => {
    const env = envDe(base);
    for (let i = 0; i < COMBINAISONS_MAX + 20; i += 1) await recevoirUsage(req({ evt: 'app_ouverte', provenance: { source: `s${i}` } }), env);
    expect(base.lignes()).toHaveLength(COMBINAISONS_MAX + 1);
    expect((await lireUsage(env, 1)).totaux.app_ouverte).toBe(COMBINAISONS_MAX + 20);
  });

  it('base absente ou en panne : 202, jamais d’erreur pour l’app', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const panne = { prepare: () => { throw new Error('D1 en panne'); } };
    for (const env of [envDe(undefined), envDe(panne)]) {
      const r = await worker.fetch(req({ evt: 'app_ouverte' }), env, CTX);
      expect(r.status).toBe(202);
      expect(await r.json()).toEqual({ ok: false });
    }
  });
});

describe('dates de Paris', () => {
  it('change de jour à minuit à Paris, hiver comme été', () => {
    expect(jourParis(new Date('2026-12-28T22:59:00Z'))).toBe('2026-12-28');
    expect(jourParis(new Date('2026-12-28T23:00:00Z'))).toBe('2026-12-29');
    expect(jourParis(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02');
  });
  it('fait commencer la semaine le lundi, même à cheval sur deux années', () => {
    expect(lundiDe('2026-12-28')).toBe('2026-12-28');
    expect(lundiDe('2027-01-03')).toBe('2026-12-28');
  });
});

describe('lecture et purge', () => {
  it('rend jours, semaines, villes et provenances, avec les jours à zéro', async () => {
    const env = envDe(base);
    const le = (j) => new Date(`${j}T10:00:00Z`);
    await recevoirUsage(req({ evt: 'app_ouverte', ville: 'rennes', provenance: LIEN }), env, le('2026-12-27'));
    await recevoirUsage(req({ evt: 'app_ouverte', ville: 'nantes' }), env, le('2026-12-28'));
    await recevoirUsage(req({ evt: 'sortie_gardee', ville: 'nantes' }), env, le('2026-12-28'));
    const u = await lireUsage(env, 3, le('2026-12-28'));
    expect(u.parJour.map((l) => [l.jour, l.app_ouverte])).toEqual([['2026-12-26', 0], ['2026-12-27', 1], ['2026-12-28', 1]]);
    expect(u.parSemaine.map((l) => [l.semaine, l.app_ouverte])).toEqual([['2026-12-21', 1], ['2026-12-28', 1]]);
    expect(u.parVille).toContainEqual({ ville: 'nantes', app_ouverte: 1, top_affiche: 0, sortie_gardee: 1, compte_cree: 0 });
    expect(u.parProvenance).toHaveLength(2);
    expect(u.totaux).toEqual({ app_ouverte: 2, top_affiche: 0, sortie_gardee: 1, compte_cree: 0 });
  });

  it('n’est lisible qu’avec le jeton admin', async () => {
    const env = envDe(base, { ADMIN_TOKEN: 'jeton-de-test', VOTES: {} });
    const lire = (h) => worker.fetch(new Request('https://w.test/admin/api/usage?jours=7', { headers: h }), env, CTX);
    expect((await lire({})).status).toBe(401);
    expect((await lire({ Authorization: 'Bearer faux' })).status).toBe(401);
    expect((await lire({ Authorization: 'Bearer jeton-de-test' })).status).toBe(200);
    expect((await worker.fetch(new Request('https://w.test/usage'), env, CTX)).status).toBe(404);
  });

  it('efface après 25 mois', async () => {
    const env = envDe(base);
    await recevoirUsage(req({ evt: 'app_ouverte' }), env, new Date('2024-11-01T10:00:00Z'));
    await recevoirUsage(req({ evt: 'app_ouverte' }), env, new Date('2024-12-15T10:00:00Z'));
    expect(await purgerUsage(env, new Date('2026-12-28T05:00:00Z'))).toBe(1);
    expect(base.lignes()).toHaveLength(1);
  });
});
