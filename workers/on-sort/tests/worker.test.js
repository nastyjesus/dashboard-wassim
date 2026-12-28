import { describe, it, expect, vi, afterEach } from 'vitest';
import worker from '../src/index.js';
import { adresseLisible } from '../src/sources/openagenda.js';

describe('adresseLisible', () => {
  it('ne répète pas la ville déjà présente dans l’adresse, colle le code postal à la ville', () => {
    expect(adresseLisible('Rue des Boires, Nantes', '44200', 'Nantes')).toBe('Rue des Boires, 44200 Nantes');
    expect(adresseLisible('2 rue du Théâtre', '35170', 'Bruz')).toBe('2 rue du Théâtre, 35170 Bruz');
    expect(adresseLisible(null, '35000', 'Rennes')).toBe('35000 Rennes');
    expect(adresseLisible('Parc du Thabor', null, null)).toBe('Parc du Thabor');
    expect(adresseLisible(null, null, null)).toBeNull();
  });
});

const CTX = { waitUntil() {} };

const ADMIN = { headers: { Authorization: 'Bearer jeton-de-test' } };

function envMock(extra = {}) {
  return {
    ADMIN_TOKEN: 'jeton-de-test',
    MOCK_MODE: 'true',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    ODS_BASE: 'https://ods.example/records',
    DATATOURISME_BASE: 'https://dt.example/v1/entertainmentAndEvent',
    DATATOURISME_API_KEY: 'cle-de-test',
    METEO_BASE: 'https://meteo.example/v1/forecast',
    ...extra,
  };
}

async function appel(path, env) {
  const res = await worker.fetch(new Request(`https://on-sort-poc.test${path}`), env, CTX);
  return { res, body: await res.json() };
}

// Réponses simulées des APIs externes pour le mode live.
function stubFetchLive() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = String(url);
    if (u.startsWith('https://ods.example/')) {
      // Lot des animations au long cours (2e requête OpenAgenda) : vide ici.
      if (new URL(u).searchParams.get('where').includes("firstdate_begin<date'")) {
        return Response.json({ results: [] });
      }
      return Response.json({
        results: [
          {
            uid: 1, title_fr: 'Heure du conte des tout-petits',
            description_fr: 'Contes et comptines pour les enfants de 0 à 3 ans. Entrée libre.',
            keywords_fr: ['jeune public'],
            firstdate_begin: '2026-08-22T10:30:00+02:00', lastdate_end: '2026-08-22T11:30:00+02:00',
            daterange_fr: 'Samedi 22 août, 10h30',
            location_name: 'Médiathèque', location_address: '2 rue du Théâtre',
            location_postalcode: '35170', location_city: 'Bruz',
            location_coordinates: { lat: 48.024, lon: -1.745 },
            canonicalurl: 'https://openagenda.example/e/1',
            conditions_fr: 'Gratuit',
          },
          {
            uid: 2, title_fr: 'Balade nature en famille',
            description_fr: 'Sortie plein air dès 3 ans dans le parc.',
            keywords_fr: ['famille'],
            firstdate_begin: '2026-08-20T14:00:00+02:00', lastdate_end: '2026-08-23T18:00:00+02:00',
            location_city: 'Rennes', location_coordinates: { lat: 48.13, lon: -1.65 },
          },
          {
            uid: 3, title_fr: 'Conférence fiscalité des entreprises',
            description_fr: 'Public adulte.',
            firstdate_begin: '2026-08-22T18:00:00+02:00', lastdate_end: '2026-08-22T20:00:00+02:00',
            location_city: 'Rennes', location_coordinates: { lat: 48.11, lon: -1.67 },
          },
        ],
      });
    }
    if (u.startsWith('https://meteo.example/')) {
      return Response.json({
        daily: {
          time: ['2026-08-22'], weather_code: [61],
          temperature_2m_max: [15.2], precipitation_probability_max: [80],
        },
      });
    }
    // DATAtourisme : l'API répond en erreur, la source se déclare en panne
    return new Response('not found', { status: 404 });
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe('/health', () => {
  it('répond ok avec l’état mock', async () => {
    const { res, body } = await appel('/health', envMock());
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.mock).toBe(true);
  });
});

describe('/top en mode mock', () => {
  it('renvoie un top marqué mock:true, scoré et trié', async () => {
    const { res, body } = await appel('/top?date=2026-08-22', envMock());
    expect(res.status).toBe(200);
    expect(body.mock).toBe(true);
    expect(body.top.length).toBeGreaterThanOrEqual(4);
    expect(body.preferee.titre).toContain('DÉMO');
    // La conférence adulte du jeu de démo est exclue par le scoring.
    expect(body.top.every((e) => !e.titre.includes('Conférence'))).toBe(true);
    // Il pleut dans la météo de démo : la préférée est un événement intérieur.
    expect(body.preferee.lieuType).toBe('interieur');
  });
});

describe('/top en mode live (APIs simulées)', () => {
  it('agrège OpenAgenda, filtre par date, score avec la météo', async () => {
    stubFetchLive();
    const { res, body } = await appel('/top?date=2026-08-22&age=3', envMock({ MOCK_MODE: 'false' }));
    expect(res.status).toBe(200);
    expect(body.mock).toBe(false);
    expect(body.sources.openagenda).toMatchObject({ ok: true, count: 3 });
    expect(body.sources.datatourisme.ok).toBe(false);
    expect(body.meteo.pluie).toBe(true);
    // La conférence adulte est exclue, le conte (intérieur) passe devant la
    // balade (extérieur) puisqu'il pleut.
    expect(body.stats.retenus).toBe(2);
    expect(body.preferee.titre).toContain('conte');
    expect(body.preferee.raisons).toContain('Gratuit');
  });

  it('survit à une panne des sources (pas de 500 ; seuls les lieux permanents restent)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 503 })));
    const { res, body } = await appel('/top?date=2026-08-22', envMock({ MOCK_MODE: 'false' }));
    expect(res.status).toBe(200);
    expect(body.stats.retenus).toBe(0);
    expect(body.top.every((ev) => ev.origine === 'lieux')).toBe(true);
    expect(body.sources.openagenda.ok).toBe(false);
  });
});

describe('/diagnostic', () => {
  it('en mock : dit que le diagnostic ne se lit pas sur du fictif', async () => {
    const { body } = await appel('/diagnostic', envMock());
    expect(body.mock).toBe(true);
  });

  it('en live : comptages famille, erreur DATAtourisme et verdict', async () => {
    stubFetchLive();
    const { body } = await appel('/diagnostic?date=2026-08-22', envMock({ MOCK_MODE: 'false' }));
    expect(body.openagenda.count).toBe(3);
    expect(body.openagenda.familleExplicite).toBeGreaterThanOrEqual(2);
    expect(body.openagenda.echantillonFamille.length).toBeGreaterThan(0);
    expect(body.datatourisme.ok).toBe(false);
    expect(body.datatourisme.erreur).toBe('HTTP 404');
    expect(body.verdict).toContain('re-tester');
  });
});

describe('pagination OpenAgenda', () => {
  it('enchaîne les pages tant que la limite est atteinte', async () => {
    const enregistrement = (i) => ({
      uid: i, title_fr: `Événement n°${i}`, description_fr: 'atelier',
      firstdate_begin: '2026-08-22T10:00:00+02:00', lastdate_end: '2026-08-22T18:00:00+02:00',
      location_city: 'Rennes', location_coordinates: { lat: 48.11, lon: -1.68 },
    });
    const appels = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('https://ods.example/')) {
        appels.push(new URL(u).searchParams);
        const p = appels.at(-1);
        const offset = Number(p.get('offset'));
        if (p.get('where').includes("firstdate_begin<date'")) {
          // Lot des animations au long cours : une page partielle.
          return Response.json({ results: Array.from({ length: 5 }, (_, i) => enregistrement(1000 + i)) });
        }
        const taille = offset === 0 ? 100 : 40; // page 2 incomplète → stop
        return Response.json({ results: Array.from({ length: taille }, (_, i) => enregistrement(offset + i)) });
      }
      return new Response('not found', { status: 404 });
    }));
    const { body } = await appel('/top?date=2026-08-22', envMock({ MOCK_MODE: 'false' }));
    expect(appels).toHaveLength(3);
    expect(body.sources.openagenda.count).toBe(145);
  });

  it('lit les récents d\'abord, du plus récent au plus ancien (bug des 300 zombies de Paris)', async () => {
    const appels = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('https://ods.example/')) {
        appels.push(new URL(u).searchParams);
        return Response.json({ results: [] });
      }
      return new Response('not found', { status: 404 });
    }));
    await appel('/top?date=2026-10-10', envMock({ MOCK_MODE: 'false' }));
    const [recents, anciens] = appels;
    expect(recents.get('where')).toContain("firstdate_begin>=date'2026-08-11'");
    expect(recents.get('order_by')).toBe('firstdate_begin desc');
    expect(anciens.get('where')).toContain("firstdate_begin<date'2026-08-11'");
    expect(anciens.get('order_by')).toBe('firstdate_begin desc');
  });
});

describe('/votes (piliers en teaser)', () => {
  function kvSimule() {
    const cles = new Set();
    return {
      put: async (cle) => { cles.add(cle); },
      list: async ({ prefix }) => ({ keys: [...cles].filter((c) => c.startsWith(prefix)).map((name) => ({ name })) }),
    };
  }

  it('enregistre un vote idempotent par appareil et compte par pilier', async () => {
    const env = envMock({ VOTES: kvSimule() });
    const voter = (appareil) => worker.fetch(new Request('https://on-sort-poc.test/votes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pilier: 'couple', appareil }),
    }), env, CTX);

    await voter('11111111-aaaa-4bbb-8ccc-222222222222');
    const res = await voter('11111111-aaaa-4bbb-8ccc-222222222222'); // revote même appareil
    expect((await res.json()).total).toBe(1);

    await voter('33333333-aaaa-4bbb-8ccc-444444444444');
    const lecture = await worker.fetch(new Request('https://on-sort-poc.test/votes'), env, CTX);
    const { votes } = await lecture.json();
    expect(votes).toEqual({ couple: 2, moi: 0, tribu: 0 });
  });

  it('refuse un pilier inconnu ou un identifiant d’appareil louche', async () => {
    const env = envMock({ VOTES: kvSimule() });
    const res = await worker.fetch(new Request('https://on-sort-poc.test/votes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pilier: 'pub', appareil: 'x' }),
    }), env, CTX);
    expect(res.status).toBe(400);
  });

  it('503 explicite si le KV n’est pas branché', async () => {
    const res = await worker.fetch(new Request('https://on-sort-poc.test/votes'), envMock(), CTX);
    expect(res.status).toBe(503);
  });
});

describe('/ville-demande (filet si Supabase est KO)', () => {
  function kvSimule() {
    const entrees = new Map();
    return {
      put: async (cle, valeur) => { entrees.set(cle, valeur); },
      list: async ({ prefix }) => ({
        keys: [...entrees.keys()].filter((c) => c.startsWith(prefix)).map((name) => ({ name })),
      }),
    };
  }

  const demander = (env, corps) => worker.fetch(new Request('https://on-sort-poc.test/ville-demande', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  }), env, CTX);

  it('enregistre une demande et compte les villes par fréquence', async () => {
    const env = envMock({ VOTES: kvSimule() });
    await demander(env, { ville: 'Saint-Brieuc', email: 'Papa@Example.com', code: '22' });
    await demander(env, { ville: 'saint brieuc' }); // même ville écrite autrement
    await demander(env, { ville: 'Nantes' });

    const res = await worker.fetch(new Request('https://on-sort-poc.test/ville-demande'), env, CTX);
    const { demandes } = await res.json();
    expect(demandes[0]).toEqual({ ville: 'saint-brieuc', total: 2 });
    expect(demandes).toContainEqual({ ville: 'nantes', total: 1 });
  });

  it('refuse une ville vide ou trop courte', async () => {
    const env = envMock({ VOTES: kvSimule() });
    const res = await demander(env, { ville: 'X' });
    expect(res.status).toBe(400);
  });

  it('503 explicite si le KV n’est pas branché', async () => {
    const res = await demander(envMock(), { ville: 'Nantes' });
    expect(res.status).toBe(503);
  });
});

describe('routes inconnues', () => {
  it('404 JSON', async () => {
    const { res, body } = await appel('/nimporte', envMock());
    expect(res.status).toBe(404);
    expect(body.error).toBe('not_found');
  });
});

describe('compteurs d’usage', () => {
  function kvSimule() {
    const entrees = new Map();
    return {
      get: async (cle) => (entrees.has(cle) ? entrees.get(cle) : null),
      put: async (cle, valeur) => { entrees.set(cle, String(valeur)); },
      list: async ({ prefix }) => ({
        keys: [...entrees.keys()].filter((c) => c.startsWith(prefix)).map((name) => ({ name })),
      }),
    };
  }

  const mesurer = (env, corps) => worker.fetch(new Request('https://on-sort-poc.test/mesure', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  }), env, CTX);

  it('incrémente le compteur du jour et rend les totaux et les taux', async () => {
    const env = envMock({ VOTES: kvSimule() });
    await mesurer(env, { evt: 'ouverture' });
    await mesurer(env, { evt: 'top' });
    await mesurer(env, { evt: 'top' });
    await mesurer(env, { evt: 'top-vide' });
    await mesurer(env, { evt: 'garde' });

    const res = await worker.fetch(new Request('https://on-sort-poc.test/mesures?jours=3', ADMIN), env, CTX);
    const body = await res.json();
    expect(body.jours).toBe(3);
    expect(body.lignes).toHaveLength(3);
    expect(body.totaux).toMatchObject({ ouverture: 1, top: 2, 'top-vide': 1, garde: 1, compte: 0 });
    // 1 garde pour 3 tops affichés (2 pleins + 1 vide) = 33,3 %
    expect(body.taux.gardeParTop).toBe(33.3);
    // Aucun compte créé alors qu'une sortie est gardée.
    expect(body.taux.compteParGarde).toBe(0);
    // Un top sur trois n'a rien trouvé.
    expect(body.taux.topVide).toBe(33.3);
  });

  it('refuse un événement hors liste', async () => {
    const env = envMock({ VOTES: kvSimule() });
    const res = await mesurer(env, { evt: 'achat' });
    expect(res.status).toBe(400);
  });

  it('refuse la lecture sans jeton admin, mais enregistre toujours', async () => {
    const env = envMock({ VOTES: kvSimule() });
    expect((await mesurer(env, { evt: 'ouverture' })).status).toBe(202);
    const lire = (e, init) => worker.fetch(new Request('https://on-sort-poc.test/mesures?jours=1', init), e, CTX);
    for (const init of [undefined, { headers: { Authorization: 'Bearer faux' } }, { headers: { Authorization: 'jeton-de-test' } }]) {
      const res = await lire(env, init);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'unauthorized' });
    }
    // Jeton non configuré côté serveur : fermé, jamais ouvert par défaut.
    expect((await lire({ ...env, ADMIN_TOKEN: undefined }, { headers: { Authorization: 'Bearer undefined' } })).status).toBe(401);
    const ok = await lire(env, ADMIN);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    expect((await ok.json()).totaux.ouverture).toBe(1);
  });

  it('plafonne la fenêtre demandée', async () => {
    const env = envMock({ VOTES: kvSimule() });
    const res = await worker.fetch(new Request('https://on-sort-poc.test/mesures?jours=9000', ADMIN), env, CTX);
    expect((await res.json()).jours).toBe(90);
  });

  it('503 explicite si le KV n’est pas branché', async () => {
    const res = await mesurer(envMock(), { evt: 'ouverture' });
    expect(res.status).toBe(503);
  });
});

describe('/top ?city= (villes de l’app)', () => {
  it('city=Lorient : position et département de Lorient, pas Rennes', async () => {
    stubFetchLive();
    const { res, body } = await appel('/top?date=2026-08-22&city=Lorient', envMock({ MOCK_MODE: 'false' }));
    expect(res.status).toBe(200);
    expect(body.ville).toEqual({ id: 'lorient', nom: 'Lorient' });
    expect(body.position).toEqual({ lat: 47.748, lon: -3.366 });
    // Les sources et la météo sont interrogées pour le Morbihan / Lorient.
    const urls = fetch.mock.calls.map(([u]) => decodeURIComponent(String(u)));
    expect(urls.some((u) => u.startsWith('https://ods.example/') && u.includes('Morbihan'))).toBe(true);
    expect(urls.some((u) => u.startsWith('https://ods.example/') && u.includes('Ille-et-Vilaine'))).toBe(false);
    expect(urls.some((u) => u.startsWith('https://meteo.example/') && u.includes('47.748'))).toBe(true);
  });

  it('accepte l’identifiant, la casse et les variantes de « Saint »', async () => {
    for (const saisie of ['stmalo', 'saint-malo', 'Saint%20Malo']) {
      const { body } = await appel(`/top?date=2026-08-22&city=${saisie}`, envMock());
      expect(body.ville.id).toBe('stmalo');
      expect(body.position).toEqual({ lat: 48.649, lon: -2.026 });
    }
    const { body } = await appel('/top?date=2026-08-22&ville=brest', envMock());
    expect(body.ville.id).toBe('brest');
  });

  it('lat/lon explicites (GPS) restent prioritaires sur la ville', async () => {
    const { body } = await appel('/top?date=2026-08-22&city=lorient&lat=47.75&lon=-3.37', envMock());
    expect(body.position).toEqual({ lat: 47.75, lon: -3.37 });
  });

  it('ville inconnue : 400, jamais un top de Rennes', async () => {
    const { res, body } = await appel('/top?date=2026-08-22&city=Atlantis', envMock());
    expect(res.status).toBe(400);
    expect(body).toEqual({ error: 'ville_inconnue', ville: 'Atlantis' });
  });

  it('sans city : Rennes par défaut, comme avant', async () => {
    const { body } = await appel('/top?date=2026-08-22', envMock());
    expect(body.ville).toBeNull();
    expect(body.position).toEqual({ lat: 48.1173, lon: -1.6778 });
  });
});

describe('/top : une position explicite choisit le département', () => {
  const odsUrls = () => fetch.mock.calls.map(([u]) => decodeURIComponent(String(u))).filter((u) => u.startsWith('https://ods.example/'));

  it('city=Lorient + lat/lon de Rennes : agenda d’Ille-et-Vilaine, pas du Morbihan', async () => {
    stubFetchLive();
    const { body } = await appel('/top?date=2026-08-22&city=lorient&lat=48.1173&lon=-1.6778', envMock({ MOCK_MODE: 'false' }));
    expect(body.position).toEqual({ lat: 48.1173, lon: -1.6778 });
    expect(odsUrls().some((u) => u.includes('Ille-et-Vilaine'))).toBe(true);
    expect(odsUrls().some((u) => u.includes('Morbihan'))).toBe(false);
  });

  it('lat/lon seuls près de Lorient : Morbihan', async () => {
    stubFetchLive();
    await appel('/top?date=2026-08-22&lat=47.75&lon=-3.37', envMock({ MOCK_MODE: 'false' }));
    expect(odsUrls().some((u) => u.includes('Morbihan'))).toBe(true);
  });

  it('dept/code explicites restent prioritaires (ce que fait l’app)', async () => {
    stubFetchLive();
    await appel('/top?date=2026-08-22&lat=47.75&lon=-3.37&dept=Finist%C3%A8re&code=29', envMock({ MOCK_MODE: 'false' }));
    expect(odsUrls().some((u) => u.includes('Finistère'))).toBe(true);
    expect(odsUrls().some((u) => u.includes('Morbihan'))).toBe(false);
  });
});

describe('/top : mention de la source DATAtourisme', () => {
  function stubAvecDatatourisme(fiche) {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('https://ods.example/')) {
        return Response.json({ results: [{
          uid: 9, title_fr: 'Heure du conte des tout-petits', description_fr: 'Pour les enfants de 0 à 3 ans.',
          firstdate_begin: '2026-08-22T10:30:00+02:00', lastdate_end: '2026-08-22T11:30:00+02:00',
          location_coordinates: { lat: 48.12, lon: -1.68 },
        }] });
      }
      if (u.startsWith('https://dt.example/')) return Response.json({ objects: [fiche], meta: { total: 1 } });
      if (u.startsWith('https://meteo.example/')) {
        return Response.json({ daily: { time: ['2026-08-22'], weather_code: [1], temperature_2m_max: [20], precipitation_probability_max: [5] } });
      }
      return new Response('not found', { status: 404 });
    }));
  }
  // Forme réelle de l'API v1 (relevée le 5 octobre 2026).
  const fiche = {
    uuid: 'dt-1',
    label: { '@fr': 'Atelier marionnettes jeune public' },
    hasDescription: [{ description: { '@fr': 'Fabrication de marionnettes pour les enfants dès 3 ans.' } }],
    takesPlaceAt: [{ startDate: '2026-08-22', endDate: '2026-08-22', startTime: '10:00', endTime: '12:00' }],
    isLocatedAt: [{ geo: { latitude: 48.115, longitude: -1.675 }, address: [{ streetAddress: ['Place du Parlement'], postalCode: '35000', addressLocality: 'Rennes' }] }],
    hasBeenCreatedBy: { legalName: 'Office de Tourisme de Rennes' },
    lastUpdate: '2026-08-01',
  };

  it('chaque sortie DATAtourisme porte source (créateur) et majLe ; les autres source: null', async () => {
    stubAvecDatatourisme(fiche);
    const { body } = await appel('/top?date=2026-08-22&age=3', envMock({ MOCK_MODE: 'false' }));
    const dt = body.top.find((e) => e.origine === 'datatourisme');
    expect(dt).toMatchObject({ titre: 'Atelier marionnettes jeune public', source: 'Office de Tourisme de Rennes', majLe: '2026-08-01' });
    const oa = body.top.find((e) => e.origine === 'openagenda');
    expect(oa).toMatchObject({ source: null, majLe: null });
  });

  it('lit aussi le nom multilingue ou en tableau ; sans nom, cite DATAtourisme', async () => {
    stubAvecDatatourisme({ ...fiche, hasBeenCreatedBy: [{ legalName: { '@fr': 'ADT 56' } }], lastUpdate: undefined, lastUpdateDatatourisme: '2026-07-30T03:34:12.868Z' });
    let { body } = await appel('/top?date=2026-08-22&age=3', envMock({ MOCK_MODE: 'false' }));
    expect(body.top.find((e) => e.origine === 'datatourisme')).toMatchObject({ source: 'ADT 56', majLe: '2026-07-30' });

    stubAvecDatatourisme({ ...fiche, hasBeenCreatedBy: undefined, lastUpdate: 'inconnue' });
    ({ body } = await appel('/top?date=2026-08-22&age=3', envMock({ MOCK_MODE: 'false' })));
    expect(body.top.find((e) => e.origine === 'datatourisme')).toMatchObject({ source: 'DATAtourisme', majLe: null });
  });
});

describe('source DATAtourisme (API v1)', () => {
  it('interroge le rayon et le jour demandés, avec la clé en en-tête', async () => {
    stubFetchLive();
    await appel('/top?date=2026-08-22&age=3&rayon=25', envMock({ MOCK_MODE: 'false' }));
    const [url, init] = fetch.mock.calls.find(([u]) => String(u).startsWith('https://dt.example/'));
    const q = new URL(String(url)).searchParams;
    expect(q.get('geo_distance')).toBe('48.1173,-1.6778,25km');
    expect(q.get('filters')).toBe('takesPlaceAt.startDate[lte]=2026-08-22 AND takesPlaceAt.endDate[gte]=2026-08-22');
    expect(q.get('fields')).toContain('hasBeenCreatedBy.legalName');
    expect(init.headers['X-API-Key']).toBe('cle-de-test');
  });

  it('sans clé : source en panne déclarée, aucun appel, le top tourne quand même', async () => {
    stubFetchLive();
    const { res, body } = await appel('/top?date=2026-08-22', envMock({ MOCK_MODE: 'false', DATATOURISME_API_KEY: undefined }));
    expect(res.status).toBe(200);
    expect(body.sources.datatourisme).toMatchObject({ ok: false, count: 0, erreur: 'cle_absente' });
    expect(fetch.mock.calls.some(([u]) => String(u).startsWith('https://dt.example/'))).toBe(false);
    expect(body.top.length).toBeGreaterThan(0);
  });
});

describe('/top : source médiathèques de Lorient', () => {
  it('interrogée à Lorient (et déclarée), ignorée ailleurs', async () => {
    stubFetchLive(); // le flux répond 404 dans ce stub : source en panne déclarée
    let { body } = await appel('/top?date=2026-08-22&city=lorient', envMock({ MOCK_MODE: 'false', MEDIATHEQUES_LORIENT_RSS: 'https://med.example/rss' }));
    expect(body.sources.mediatheques_lorient).toMatchObject({ ok: false, count: 0, erreur: 'HTTP 404' });

    stubFetchLive();
    ({ body } = await appel('/top?date=2026-08-22&city=rennes', envMock({ MOCK_MODE: 'false', MEDIATHEQUES_LORIENT_RSS: 'https://med.example/rss' })));
    expect(body.sources.mediatheques_lorient).toBeUndefined();
    expect(fetch.mock.calls.some(([u]) => String(u).startsWith('https://med.example/'))).toBe(false);
  });
});
