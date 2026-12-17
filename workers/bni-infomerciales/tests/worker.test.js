// Tests des routes avec un KV simulé en mémoire. Le vrai KV est vérifié par
// le smoke test du workflow de déploiement.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import worker from '../src/index.js';

class KVMemoire {
  constructor() { this.donnees = new Map(); }
  async get(cle, type) {
    if (!this.donnees.has(cle)) return null;
    const v = this.donnees.get(cle);
    if (type === 'json') return JSON.parse(v);
    if (type === 'arrayBuffer') return v;
    return v;
  }
  async put(cle, valeur) { this.donnees.set(cle, valeur); }
  async delete(cle) { this.donnees.delete(cle); }
  async list({ prefix }) { return { keys: [...this.donnees.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; }
}

const ADMIN = 'admin-secret';
let env;

async function appel(path, { methode = 'GET', corps, admin, type } = {}) {
  const headers = {};
  if (admin) headers['X-Wassim-Auth'] = admin;
  let body;
  if (corps instanceof Uint8Array) { body = corps; headers['Content-Type'] = type ?? 'image/jpeg'; }
  else if (corps !== undefined) { body = JSON.stringify(corps); headers['Content-Type'] = 'application/json'; }
  const res = await worker.fetch(new Request(`https://bni.test${path}`, { method: methode, headers, body }), env);
  const ct = res.headers.get('Content-Type') || '';
  return { res, body: ct.includes('json') ? await res.json() : await res.text() };
}

const MEMBRES = [
  { slide_id: 101, nom: 'Paul MARTIN', metier: 'C.G.P', recherche: '', a_une_photo: false },
  { slide_id: 202, nom: 'Céline DURAND', metier: 'Prévoyance', recherche: 'Ancien texte', a_une_photo: true },
];

async function lienDe(nom) {
  const { body } = await appel('/api/admin/etat', { admin: ADMIN });
  const lien = body.membres.find((m) => m.nom === nom).lien;
  return new URL(lien).searchParams.get('m');
}

beforeEach(async () => {
  env = { KV: new KVMemoire(), WASSIM_AUTH_TOKEN: ADMIN };
  await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, message: 'sync', membres: MEMBRES } });
});

describe('pages', () => {
  it('sert la page membre et la page admin', async () => {
    expect((await appel('/')).body).toContain('Ton infomerciale de la semaine');
    expect((await appel('/admin')).body).toContain('Jeton admin');
    expect((await appel('/health')).body).toEqual({ ok: true });
  });

  it('sert le complément PowerPoint (page, manifeste, icône)', async () => {
    expect((await appel('/addin')).body).toContain('PowerPoint.run');
    const { res, body } = await appel('/addin/manifest.xml');
    expect(res.headers.get('Content-Type')).toContain('xml');
    expect(body).toContain('<SourceLocation DefaultValue="https://bni.test/addin"/>');
    expect(body).toContain('<Host Name="Presentation"/>');
    const icone = await worker.fetch(new Request('https://bni.test/addin/icone.png'), env);
    const octets = new Uint8Array(await icone.arrayBuffer());
    expect([...octets.slice(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
  });
});

describe('membres', () => {
  it('refuse un lien inconnu', async () => {
    const { res } = await appel('/api/moi?m=faux');
    expect(res.status).toBe(403);
  });

  it('dépose photo + recherche avec son lien perso', async () => {
    const m = await lienDe('Paul MARTIN');
    const moi = await appel(`/api/moi?m=${m}`);
    expect(moi.body).toMatchObject({ nom: 'Paul MARTIN', metier: 'C.G.P', depot: null });

    const photo = await appel(`/api/photo?m=${m}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]) });
    expect(photo.res.status).toBe(200);
    const depot = await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: '  Marie   DUPONT – DRH ' } });
    expect(depot.body).toMatchObject({ slide_id: 101, a_photo: true, recherche: 'Marie DUPONT – DRH' });

    const relu = await appel(`/api/photo?m=${m}`);
    expect(relu.res.headers.get('Content-Type')).toBe('image/jpeg');
  });

  it('refuse une photo qui n\'est pas un JPEG', async () => {
    const m = await lienDe('Paul MARTIN');
    const { res } = await appel(`/api/photo?m=${m}`, { methode: 'PUT', corps: new Uint8Array([1]), type: 'image/png' });
    expect(res.status).toBe(400);
  });

  it('ne donne jamais accès au jeton Microsoft', async () => {
    await appel('/api/job/ms', { methode: 'PUT', admin: ADMIN, corps: { refresh_token: 'secret-ms', client_id: 'c' } });
    const m = await lienDe('Paul MARTIN');
    const { body } = await appel(`/api/moi?m=${m}`);
    expect(JSON.stringify(body)).not.toContain('secret-ms');
    expect((await appel('/api/job/entree')).res.status).toBe(401);
  });
});

describe('suppléants', () => {
  it('liste réservée aux membres, chargée par l’admin', async () => {
    const liste = [{ nom: 'Dupont', prenom: ' Marie ', email: 'm@exemple.fr', tel: '06 00 00 00 00' }, { nom: '', prenom: '' }];
    expect((await appel('/api/admin/suppleants', { methode: 'PUT', corps: { suppleants: liste } })).res.status).toBe(401);
    const charge = await appel('/api/admin/suppleants', { methode: 'PUT', admin: ADMIN, corps: { suppleants: liste } });
    expect(charge.body).toEqual({ ok: true, nombre: 1 });

    expect((await appel('/api/suppleants?m=faux')).res.status).toBe(403);
    const m = await lienDe('Paul MARTIN');
    const { body } = await appel(`/api/suppleants?m=${m}`);
    expect(body.suppleants).toEqual([{ nom: 'Dupont', prenom: 'Marie', email: 'm@exemple.fr', tel: '06 00 00 00 00' }]);
  });
});

describe('objectifs annuels', () => {
  it('le membre enregistre son objectif, l’admin le voit', async () => {
    const m = await lienDe('Paul MARTIN');
    expect((await appel(`/api/moi?m=${m}`)).body.objectifs).toBeNull();

    const ko = await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: 'beaucoup', recos: 5 } });
    expect(ko.res.status).toBe(400);
    expect((await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: 50000, recos: 0 } })).res.status).toBe(400);

    const ok = await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: '45 000', recos: '12' } });
    expect(ok.body).toMatchObject({ ca_ht: 45000, recos: 12 });
    expect((await appel(`/api/moi?m=${m}`)).body.objectifs).toMatchObject({ ca_ht: 45000, recos: 12 });

    const { body } = await appel('/api/admin/etat', { admin: ADMIN });
    expect(body.membres.find((x) => x.nom === 'Paul MARTIN').objectifs).toMatchObject({ ca_ht: 45000, recos: 12 });
    expect(body.membres.find((x) => x.nom === 'Céline DURAND').objectifs).toBeNull();
  });

  it('enregistre les métiers prescripteurs seuls, refuse un formulaire vide', async () => {
    const m = await lienDe('Paul MARTIN');
    expect((await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: '', recos: '', metiers: '  ' } })).res.status).toBe(400);
    const ok = await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: '', recos: '', metiers: ' Notaire \n\n Expert-comptable  ' } });
    expect(ok.body).toMatchObject({ ca_ht: null, recos: null, metiers: 'Notaire\nExpert-comptable' });
  });

  it('suit le membre quand sa slide est recréée', async () => {
    const m = await lienDe('Céline DURAND');
    await appel(`/api/objectifs?m=${m}`, { methode: 'POST', corps: { ca_ht: 30000, recos: 6 } });
    const recree = [MEMBRES[0], { ...MEMBRES[1], slide_id: 909 }];
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, membres: recree } });
    expect((await appel(`/api/moi?m=${m}`)).body.objectifs).toMatchObject({ ca_ht: 30000, recos: 6 });
  });
});

describe('suivi hebdo', () => {
  it('compte les infomerciales et les vraies nouvelles demandes de la semaine', async () => {
    const paul = await lienDe('Paul MARTIN');
    const celine = await lienDe('Céline DURAND');
    await appel(`/api/photo?m=${paul}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8]) });
    // Céline renvoie le texte déjà sur sa slide (pré-rempli) : pas une nouvelle demande
    await appel(`/api/depot?m=${celine}`, { methode: 'POST', corps: { recherche: 'Ancien texte' } });
    let { body } = await appel('/api/admin/etat', { admin: ADMIN });
    let semaine = body.suivi.find((x) => x.lundi === body.semaine_en_cours);
    expect(semaine).toEqual({ lundi: body.semaine_en_cours, infomerciales: 1, demandes: 0 });

    await appel(`/api/depot?m=${celine}`, { methode: 'POST', corps: { recherche: 'Nouvelle demande' } });
    ({ body } = await appel('/api/admin/etat', { admin: ADMIN }));
    semaine = body.suivi.find((x) => x.lundi === body.semaine_en_cours);
    expect(semaine).toMatchObject({ infomerciales: 1, demandes: 1 });
  });
});

describe('rappels hebdo', () => {
  // lundi 16/11/2026 et mercredi 18/11/2026, 9h à Paris (8h UTC)
  const LUNDI = '2026-11-16T08:00:00Z';
  const MERCREDI = '2026-11-18T08:00:00Z';

  beforeEach(async () => {
    await appel('/api/admin/emails', { methode: 'PUT', admin: ADMIN, corps: { emails: { 101: 'paul@exemple.fr', 202: 'celine@exemple.fr', 303: 'pas-un-email' } } });
  });

  it('calcule le lundi de la semaine à l’heure de Paris', async () => {
    const { lundiParis } = await import('../src/index.js');
    expect(lundiParis(new Date(MERCREDI))).toBe('2026-11-16');
    expect(lundiParis(new Date('2026-11-15T23:30:00Z'))).toBe('2026-11-16'); // lundi 0h30 à Paris
    expect(lundiParis(new Date('2026-11-22T20:00:00Z'))).toBe('2026-11-16'); // dimanche soir
  });

  it('lundi : un mail perso à chaque membre avec email, limite mercredi 19h', async () => {
    expect((await appel(`/api/admin/rappels?type=lundi&maintenant=${LUNDI}`)).res.status).toBe(401);
    const { body } = await appel(`/api/admin/rappels?type=lundi&maintenant=${LUNDI}`, { admin: ADMIN });
    expect(body.mails.map((x) => x.email)).toEqual(['paul@exemple.fr', 'celine@exemple.fr']);
    const paul = body.mails[0];
    expect(paul.texte).toContain('Bonjour Paul,');
    expect(paul.texte).toContain('mercredi 19h');
    expect(paul.texte).toContain(`https://bni.test/?m=${await lienDe('Paul MARTIN')}`);
    expect(paul.texte).toContain('objectif BNI de l');
    // une fois l'objectif rempli, la ligne disparaît
    await appel(`/api/objectifs?m=${await lienDe('Paul MARTIN')}`, { methode: 'POST', corps: { ca_ht: 1000, recos: 1 } });
    const { body: apres } = await appel(`/api/admin/rappels?type=lundi&maintenant=${LUNDI}`, { admin: ADMIN });
    expect(apres.mails[0].texte).not.toContain('objectif BNI de l');
  });

  it('mercredi : seulement ceux qui n’ont rien envoyé depuis lundi', async () => {
    const m = await lienDe('Paul MARTIN');
    // dépôt daté du mardi de la semaine simulée (horloge figée : le test ne dépend plus du jour réel)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-17T10:00:00Z'));
    try { await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: 'Ma demande' } }); } finally { vi.useRealTimers(); }
    const { body } = await appel(`/api/admin/rappels?type=mercredi&maintenant=${MERCREDI}`, { admin: ADMIN });
    expect(body.mails.map((x) => x.email)).toEqual(['celine@exemple.fr']);
    expect(body.mails.at(-1).texte).toContain('ce soir, mercredi 19h');
  });

  it('refuse un type inconnu', async () => {
    expect((await appel('/api/admin/rappels?type=jeudi', { admin: ADMIN })).res.status).toBe(400);
  });

  it('refuse une date « maintenant » illisible', async () => {
    expect((await appel('/api/admin/rappels?type=mercredi&maintenant=pas-une-date', { admin: ADMIN })).res.status).toBe(400);
  });
});

describe('relance du mercredi : qui a déjà envoyé', () => {
  // semaine du lundi 16/11/2026 (heure d'hiver, Paris = UTC+1) ; relance mercredi 18/11 14h
  const RELANCE = '2026-11-18T13:00:00Z';
  const PAUL = 'paul@exemple.fr';
  const CELINE = 'celine@exemple.fr';

  beforeEach(async () => {
    await appel('/api/admin/emails', { methode: 'PUT', admin: ADMIN, corps: { emails: { 101: PAUL, 202: CELINE } } });
  });
  afterEach(() => vi.useRealTimers());

  // fait agir le membre à une date donnée (horloge simulée)
  async function aLaDate(iso, action) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
    try { return await action(); } finally { vi.useRealTimers(); }
  }
  const photo = (m) => appel(`/api/photo?m=${m}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8]) });
  const demande = (m, recherche) => appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche } });
  const relance = async (maintenant = RELANCE) => (await appel(`/api/admin/rappels?type=mercredi&maintenant=${maintenant}`, { admin: ADMIN })).body;
  const destinataires = async (maintenant) => (await relance(maintenant)).mails.map((x) => x.email);

  it('dépôt en attente (photo + demande) : pas relancé, récapitulatif sans email', async () => {
    const m = await lienDe('Paul MARTIN');
    await aLaDate('2026-11-17T09:00:00Z', async () => { await photo(m); await demande(m, 'Une demande'); });
    const body = await relance();
    expect(body.mails.map((x) => x.email)).toEqual([CELINE]);
    expect(body.recap).toEqual({ membres: 2, sans_email_ou_lien: 0, exclus_deja_envoye: 1, a_envoyer: 1 });
    expect(JSON.stringify(body.recap)).not.toContain('@');
  });

  it('dépôt appliqué (depot effacé par le job) : pas relancé', async () => {
    const m = await lienDe('Paul MARTIN');
    const depot = await aLaDate('2026-11-16T10:00:00Z', async () => (await demande(m, 'Une demande')).body);
    await aLaDate('2026-11-17T00:30:00Z', () => appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, appliques: [{ slide_id: 101, date: depot.date }] } }));
    expect(env.KV.donnees.has('depot:101')).toBe(false);
    expect(await destinataires()).toEqual([CELINE]);
  });

  it('demande seule : pas relancé', async () => {
    const m = await lienDe('Céline DURAND');
    await aLaDate('2026-11-17T18:00:00Z', () => demande(m, 'Nouvelle demande'));
    expect(await destinataires()).toEqual([PAUL]);
  });

  it('photo seule : pas relancé', async () => {
    const m = await lienDe('Céline DURAND');
    await aLaDate('2026-11-18T07:00:00Z', () => photo(m));
    expect(await destinataires()).toEqual([PAUL]);
  });

  it('dépôt du dimanche soir (semaine précédente) : relancé', async () => {
    const m = await lienDe('Paul MARTIN');
    await aLaDate('2026-11-15T22:30:00Z', () => photo(m)); // dimanche 15/11 23h30 à Paris
    expect(await destinataires()).toEqual([PAUL, CELINE]);
  });

  it('dépôt le lundi à 0h30 à Paris (heure d’hiver, encore dimanche en UTC) : pas relancé', async () => {
    const m = await lienDe('Paul MARTIN');
    await aLaDate('2026-11-15T23:30:00Z', () => photo(m));
    expect(await destinataires()).toEqual([CELINE]);
  });

  it('slide recréée après le dépôt (nouvel identifiant) : pas relancé, l’email suit', async () => {
    const m = await lienDe('Céline DURAND');
    await aLaDate('2026-11-17T09:00:00Z', async () => {
      const depot = (await photo(m)).body;
      await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, appliques: [{ slide_id: 202, date: depot.date }] } });
      const recree = [MEMBRES[0], { ...MEMBRES[1], slide_id: 909 }];
      await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, membres: recree } });
    });
    expect(await destinataires()).toEqual([PAUL]);
    // la semaine suivante, elle reçoit bien le rappel sur sa nouvelle slide
    expect(await destinataires('2026-11-25T13:00:00Z')).toEqual([PAUL, CELINE]);
  });

  it('trace dans le journal de la semaine seule (dépôt et historique effacés) : pas relancé', async () => {
    const m = await lienDe('Paul MARTIN');
    await aLaDate('2026-11-16T12:00:00Z', () => photo(m));
    await env.KV.delete('depot:101');
    expect(await destinataires()).toEqual([CELINE]);
  });

  it('le lundi aussi, un membre qui a déjà envoyé n’est pas relancé', async () => {
    const m = await lienDe('Paul MARTIN');
    await aLaDate('2026-11-16T07:00:00Z', () => photo(m));
    const body = (await appel('/api/admin/rappels?type=lundi&maintenant=2026-11-18T11:38:00Z', { admin: ADMIN })).body;
    expect(body.mails.map((x) => x.email)).toEqual([CELINE]);
  });

  it('l’admin dit la même chose que la relance', async () => {
    const m = await lienDe('Paul MARTIN');
    await demande(m, 'Une demande'); // horloge réelle : semaine en cours pour l'admin
    const { body } = await appel('/api/admin/etat', { admin: ADMIN });
    const parNom = Object.fromEntries(body.membres.map((x) => [x.nom, x.envoye_cette_semaine]));
    expect(parNom).toEqual({ 'Paul MARTIN': true, 'Céline DURAND': false });
    const { body: r } = await appel('/api/admin/rappels?type=mercredi', { admin: ADMIN });
    expect(r.mails.map((x) => x.email)).toEqual([CELINE]);
  });
});

describe('règle « a envoyé cette semaine »', () => {
  it('borne la semaine du lundi 0h au dimanche 23h59, heure de Paris', async () => {
    const { dansLaSemaine, aEnvoyeCetteSemaine } = await import('../src/index.js');
    expect(dansLaSemaine('2026-11-15T22:59:59Z', '2026-11-16')).toBe(false); // dimanche 23h59 Paris
    expect(dansLaSemaine('2026-11-15T23:00:00Z', '2026-11-16')).toBe(true); // lundi 0h Paris
    expect(dansLaSemaine('2026-11-22T22:59:59Z', '2026-11-16')).toBe(true); // dimanche suivant 23h59
    expect(dansLaSemaine('2026-11-22T23:00:00Z', '2026-11-16')).toBe(false); // lundi suivant
    expect(dansLaSemaine('pas-une-date', '2026-11-16')).toBe(false);
    expect(aEnvoyeCetteSemaine({ trace: { photo: false, demande: false } }, '2026-11-16')).toBe(false);
    expect(aEnvoyeCetteSemaine({ applique: { date: '2026-11-17T08:00:00Z', statut: 'introuvable' } }, '2026-11-16')).toBe(true);
  });
});

describe('admin et job', () => {
  it('protège l\'admin par jeton', async () => {
    expect((await appel('/api/admin/etat')).res.status).toBe(401);
    expect((await appel('/api/admin/etat', { admin: 'mauvais' })).res.status).toBe(401);
  });

  it('accepte aussi le jeton admin propre au module', async () => {
    env.BNI_ADMIN_TOKEN = 'bni-secret';
    expect((await appel('/api/admin/etat', { admin: 'bni-secret' })).res.status).toBe(200);
    expect((await appel('/api/admin/etat', { admin: '' })).res.status).toBe(401);
  });

  it('crée un lien perso par membre, stable entre deux synchros', async () => {
    const avant = await lienDe('Céline DURAND');
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, membres: MEMBRES } });
    expect(await lienDe('Céline DURAND')).toBe(avant);
    expect(avant).not.toBe(await lienDe('Paul MARTIN'));
  });

  it('donne les dépôts au job puis efface ceux appliqués', async () => {
    const m = await lienDe('Paul MARTIN');
    await appel(`/api/photo?m=${m}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8]) });
    const { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    expect(entree.depots).toHaveLength(1);
    const { slide_id, date } = entree.depots[0];

    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, message: '1 slide', appliques: [{ slide_id, date }] } });
    expect((await appel('/api/job/entree', { admin: ADMIN })).body.depots).toHaveLength(0);
    expect((await appel('/api/admin/etat', { admin: ADMIN })).body.dernier_run).toMatchObject({ ok: true, mis_a_jour: 1 });
  });

  it('reporte la demande appliquée dans la fiche du membre (complément PowerPoint)', async () => {
    const m = await lienDe('Céline DURAND');
    await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: 'Nouvelle demande' } });
    const { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, appliques: [{ slide_id: 202, date: entree.depots[0].date }] } });
    const moi = await appel(`/api/moi?m=${m}`);
    expect(moi.body).toMatchObject({ recherche: 'Nouvelle demande', depot: null });
  });

  it('garde la trace de ce qui est posé sur la présentation (et des slides introuvables)', async () => {
    const paul = await lienDe('Paul MARTIN');
    const celine = await lienDe('Céline DURAND');
    await appel(`/api/photo?m=${paul}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8, 7]) });
    await appel(`/api/depot?m=${paul}`, { methode: 'POST', corps: { recherche: 'Demande Paul' } });
    await appel(`/api/depot?m=${celine}`, { methode: 'POST', corps: { recherche: 'Demande Céline' } });
    const { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    const date = (id) => entree.depots.find((d) => d.slide_id === id).date;
    const { body: run } = await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, appliques: [
      { slide_id: 101, date: date(101), orphelin: false },
      { slide_id: 202, date: date(202), orphelin: true },
    ] } });
    expect(run.mis_a_jour).toBe(1);

    const { body: etat } = await appel('/api/admin/etat', { admin: ADMIN });
    const de = (nom) => etat.membres.find((m) => m.nom === nom);
    expect(de('Paul MARTIN')).toMatchObject({ depot: null, applique: { statut: 'pose', recherche: 'Demande Paul', a_photo: true } });
    expect(de('Céline DURAND')).toMatchObject({ depot: null, applique: { statut: 'introuvable' }, recherche: 'Ancien texte' });
    const photo = await appel('/api/admin/photo-appliquee/101', { admin: ADMIN });
    expect(photo.res.status).toBe(200);
    expect((await appel('/api/admin/photo/101', { admin: ADMIN })).res.status).toBe(404);
  });

  it('garde un dépôt modifié pendant que le job tournait', async () => {
    const m = await lienDe('Paul MARTIN');
    await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: 'v1' } });
    const { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    await new Promise((r) => setTimeout(r, 5));
    await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: 'v2' } });

    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, appliques: [{ slide_id: 101, date: entree.depots[0].date }] } });
    const reste = (await appel('/api/job/entree', { admin: ADMIN })).body.depots;
    expect(reste).toHaveLength(1);
    expect(reste[0].recherche).toBe('v2');
  });

  it('stocke le jeton Microsoft en fusionnant la config', async () => {
    await appel('/api/job/ms', { methode: 'PUT', admin: ADMIN, corps: { refresh_token: 'r1', client_id: 'c', item_id: 'i', drive_id: 'd' } });
    await appel('/api/job/ms', { methode: 'PUT', admin: ADMIN, corps: { refresh_token: 'r2' } });
    const { body } = await appel('/api/job/entree', { admin: ADMIN });
    expect(body.ms).toEqual({ refresh_token: 'r2', client_id: 'c', item_id: 'i', drive_id: 'd' });
  });

  it('accepte un jeton rclone (sans inscription Azure)', async () => {
    const ok = await appel('/api/job/ms', { methode: 'PUT', admin: ADMIN, corps: { rclone_token: '{"access_token":"a"}', drive_id: 'd', item_id: 'i' } });
    expect(ok.res.status).toBe(200);
    expect((await appel('/api/admin/etat', { admin: ADMIN })).body.microsoft_connecte).toBe(true);
  });

  it('refuse une config Microsoft sans jeton', async () => {
    const { res } = await appel('/api/job/ms', { methode: 'PUT', admin: ADMIN, corps: { drive_id: 'd' } });
    expect(res.status).toBe(400);
  });

  it('garde le lien perso et le dépôt quand la slide est recréée (nouvel identifiant)', async () => {
    const m = await lienDe('Céline DURAND');
    await appel(`/api/photo?m=${m}`, { methode: 'PUT', corps: new Uint8Array([0xff, 0xd8]) });
    await appel(`/api/depot?m=${m}`, { methode: 'POST', corps: { recherche: 'Ma demande' } });
    // la slide de Céline a été supprimée puis recréée : identifiant 909, accents différents
    const recree = [MEMBRES[0], { ...MEMBRES[1], slide_id: 909, nom: 'Celine  Durand' }];
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, membres: recree } });

    expect(await lienDe('Celine  Durand')).toBe(m);
    const moi = await appel(`/api/moi?m=${m}`);
    expect(moi.body.depot).toMatchObject({ slide_id: 909, recherche: 'Ma demande', a_photo: true });
    expect((await appel(`/api/photo?m=${m}`)).res.status).toBe(200);
    expect((await appel('/api/job/entree', { admin: ADMIN })).body.depots.map((d) => d.slide_id)).toEqual([909]);
  });

  it('ne déplace rien si la slide a simplement changé de position', async () => {
    const avant = await lienDe('Paul MARTIN');
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, membres: [MEMBRES[1], MEMBRES[0]] } });
    expect(await lienDe('Paul MARTIN')).toBe(avant);
  });

  it('garde l\'historique des passages et le sert au job et à l\'admin', async () => {
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: false, message: 'échec : réseau', source: 'job', creneau: '2026-11-25 mercredi soir' } });
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, message: '0 slide', source: 'job', creneau: '2026-11-25 mercredi soir' } });
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, message: 'complément' } });

    const { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    expect(entree.passages.map((p) => [p.source, p.ok, p.creneau])).toEqual([
      ['complement', true, null],
      ['job', true, '2026-11-25 mercredi soir'],
      ['job', false, '2026-11-25 mercredi soir'],
      ['complement', true, null], // synchro du beforeEach
    ]);
    const { body: etat } = await appel('/api/admin/etat', { admin: ADMIN });
    expect(etat.passages_job).toHaveLength(2);
    expect(etat.passages_job.every((p) => p.source === 'job')).toBe(true);
    expect(etat.passages_job[0]).toMatchObject({ ok: true, creneau: '2026-11-25 mercredi soir' });
    expect(etat.dernier_run.message).toBe('complément');
  });

  it('limite l\'historique des passages à 20', async () => {
    for (let i = 0; i < 25; i++) {
      await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, message: `n${i}`, source: 'job' } });
    }
    const { passages } = (await appel('/api/job/entree', { admin: ADMIN })).body;
    expect(passages).toHaveLength(20);
    expect(passages[0].message).toBe('n24');
  });

  it('second passage (jeudi midi) : ne sert que les dépôts arrivés depuis', async () => {
    const paul = await lienDe('Paul MARTIN');
    const celine = await lienDe('Céline DURAND');
    await appel(`/api/depot?m=${paul}`, { methode: 'POST', corps: { recherche: 'Paul mercredi' } });
    let { body: entree } = await appel('/api/job/entree', { admin: ADMIN });
    await appel('/api/job/resultat', { methode: 'POST', admin: ADMIN, corps: { ok: true, source: 'job', creneau: '2026-11-25 mercredi soir', appliques: [{ slide_id: 101, date: entree.depots[0].date }] } });

    await appel(`/api/depot?m=${celine}`, { methode: 'POST', corps: { recherche: 'Céline jeudi' } });
    ({ body: entree } = await appel('/api/job/entree', { admin: ADMIN }));
    expect(entree.depots.map((d) => d.slide_id)).toEqual([202]);
    expect(entree.passages[0]).toMatchObject({ ok: true, source: 'job', creneau: '2026-11-25 mercredi soir', mis_a_jour: 1 });
  });

  it('pause vacances : aucun rappel ni notification entre debut et fin, puis reprise', async () => {
    const { body: p } = await appel('/api/admin/pause', { methode: 'PUT', admin: ADMIN, corps: { debut: '2026-11-15T00:00:00Z', fin: '2026-11-20T00:00:00Z' } });
    expect(p.pause).toEqual({ debut: '2026-11-15T00:00:00.000Z', fin: '2026-11-20T00:00:00.000Z' });
    const { body } = await appel(`/api/admin/rappels?type=lundi&maintenant=2026-11-16T08:00:00Z`, { admin: ADMIN });
    expect(body).toEqual({ type: 'lundi', recap: { pause: true }, mails: [] });
    const { body: notif } = await appel(`/api/admin/conference/notifications?maintenant=2026-11-16T08:00:00Z`, { admin: ADMIN });
    expect(notif.mails).toEqual([]);
    expect((await appel('/api/admin/etat', { admin: ADMIN })).body.pause).toMatchObject({ fin: '2026-11-20T00:00:00.000Z' });
    expect((await appel('/api/admin/pause', { methode: 'PUT', admin: ADMIN, corps: { debut: 'x', fin: 'y' } })).res.status).toBe(400);
    await appel('/api/admin/pause', { methode: 'PUT', admin: ADMIN, corps: { debut: null, fin: null } });
    const { body: apres } = await appel(`/api/admin/rappels?type=lundi&maintenant=2026-11-16T08:00:00Z`, { admin: ADMIN });
    expect(apres.recap?.pause).toBeUndefined();
  });

  it('explique quand le bouton n\'est pas configuré', async () => {
    const { res } = await appel('/api/admin/appliquer', { methode: 'POST', admin: ADMIN });
    expect(res.status).toBe(501);
  });
});
