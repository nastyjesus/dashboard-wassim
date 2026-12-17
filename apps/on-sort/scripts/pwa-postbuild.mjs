// Transforme l'export web Expo (dist/) en PWA installable et prête à partager :
// - injecte dans index.html : langue fr, meta PWA, noindex, Open Graph
//   (aperçu WhatsApp), manifest, enregistrement du service worker ;
// - écrit manifest.webmanifest, sw.js, robots.txt, /confidentialite ;
// - écrit _headers (en-têtes de sécurité + cache long des fichiers hachés),
//   lu par Cloudflare au déploiement (wrangler ≥ 3.114 le transmet) ;
// - copie les icônes PWA dans dist/icons/ ;
// - vérifie le résultat et ÉCHOUE (code 1) si quelque chose manque : mieux vaut
//   un déploiement rouge qu'une PWA cassée en ligne.
//
// Usage : node scripts/pwa-postbuild.mjs [dossier]   (défaut : ./dist)
// Lancé après `expo export -p web`. L'app est servie à la racine du domaine
// (worker papa-parfait-web), donc tous les chemins sont absolus depuis « / ».
//
// Variables d'environnement (facultatives) :
// - PWA_ORIGIN : URL publique de l'app, sans barre finale. Sert aux balises
//   Open Graph, qui exigent des URL absolues. Par défaut l'adresse workers.dev ;
//   à passer à https://app.papaparfait.fr le jour de la bascule DNS.
// - EXPO_PUBLIC_WORKER_URL / EXPO_PUBLIC_SUPABASE_URL : ajoutées à la CSP
//   (connect-src) si elles sont posées au build.

import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';

const ici = dirname(fileURLToPath(import.meta.url));
const racine = join(ici, '..');
const dist = resolve(process.argv[2] || join(racine, 'dist'));
const assets = join(racine, 'assets');

const NOM = 'Papa Parfait';
const DESCRIPTION = 'Les meilleures sorties pour tes enfants, autour de toi, météo comprise.';
// Charte « Cockpit clair » (docs/charte-graphique.md) : la barre du navigateur
// prend l'encre du bandeau instrument, l'écran de démarrage le sable du fond.
// L'ambre reste réservé au GO dans l'app — il ne décore pas le chrome.
const THEME = '#1B1815';
const FOND = '#ECE6DA';

const ORIGINE_DEFAUT = 'https://papa-parfait-web.loumiwassim.workers.dev';
const ORIGINE = (process.env.PWA_ORIGIN || ORIGINE_DEFAUT).replace(/\/+$/, '');
const WORKER_DEFAUT = 'https://on-sort-poc.loumiwassim.workers.dev';

const erreurs = [];
const avertir = (m) => console.warn(`⚠ ${m}`);
function stop(message) {
  console.error(`✗ PWA post-build : ${message}`);
  process.exit(1);
}

// 0. Garde-fous d'entrée.
if (!/^https:\/\/[a-z0-9.-]+$/i.test(ORIGINE)) stop(`PWA_ORIGIN invalide : « ${ORIGINE} » (attendu https://hote, sans chemin).`);
const indexPath = join(dist, 'index.html');
if (!existsSync(indexPath)) stop(`${indexPath} introuvable — lancer d'abord \`npx expo export --platform web\`.`);
let html = readFileSync(indexPath, 'utf8');
if (html.includes('rel="manifest"')) stop('index.html a déjà été post-traité (double exécution ?). Refaire l\'export.');
for (const repere of ['</head>', '</body>', '<html']) {
  if (!html.includes(repere)) stop(`index.html ne contient pas ${repere} : le gabarit Expo a changé, revoir ce script.`);
}
const bundles = listerFichiers(join(dist, '_expo', 'static', 'js', 'web')).filter((f) => f.endsWith('.js'));
if (!bundles.length) stop('aucun bundle JS dans _expo/static/js/web.');
// Polices sous /assets/node_modules/@expo-google-fonts/… : Cloudflare répond
// 307 vers la forme encodée (%40) avant de servir le fichier — une
// redirection de plus par police au premier chargement (4 sur le chemin
// critique, mesuré le 15/11/2026). On écrit directement la forme encodée dans
// le bundle ; le nom haché du fichier ne bouge pas (contenu déterministe).
let redirectionsEvitees = 0;
for (const f of bundles) {
  const code = readFileSync(f, 'utf8');
  const corrige = code.replace(/\/assets\/node_modules\/@/g, () => { redirectionsEvitees += 1; return '/assets/node_modules/%40'; });
  if (corrige !== code) writeFileSync(f, corrige);
}
const codeBundles = bundles.map((f) => readFileSync(f, 'utf8')).join('\n');
// Le cache Metro peut figer une ancienne valeur de EXPO_PUBLIC_WORKER_URL
// (constaté en local : un bundle pointait sur http://127.0.0.1:8799).
if (!process.env.EXPO_PUBLIC_WORKER_URL && !codeBundles.includes(WORKER_DEFAUT)) {
  stop(`le bundle ne pointe pas sur ${WORKER_DEFAUT}. Cache Metro périmé ? Relancer l'export avec --clear.`);
}
// Hash du bundle principal : versionne le cache du service worker.
const versionBuild = createHash('sha256').update(codeBundles).digest('hex').slice(0, 12);

// 1. Icônes.
mkdirSync(join(dist, 'icons'), { recursive: true });
for (const f of ['pwa-192.png', 'pwa-512.png', 'pwa-512-maskable.png', 'apple-touch-icon.png']) {
  copyFileSync(join(assets, f), join(dist, 'icons', f));
}

// Image de partage (WhatsApp, SMS, réseaux) : `assets/partage.png` en
// 1200×630 si elle existe, sinon l'icône 512 (aperçu carré, plus petit).
let imagePartage = { chemin: '/icons/pwa-512.png', ...taillePng(join(assets, 'pwa-512.png')), grande: false };
if (existsSync(join(assets, 'partage.png'))) {
  copyFileSync(join(assets, 'partage.png'), join(dist, 'icons', 'partage.png'));
  imagePartage = { chemin: '/icons/partage.png', ...taillePng(join(assets, 'partage.png')), grande: true };
} else {
  avertir('assets/partage.png absent : l\'aperçu de lien utilise l\'icône 512 (carrée).');
}

// 2. Manifest.
const manifest = {
  id: '/',
  name: NOM,
  short_name: NOM,
  description: DESCRIPTION,
  lang: 'fr',
  dir: 'ltr',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait',
  background_color: FOND,
  theme_color: THEME,
  icons: [
    { src: '/icons/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/pwa-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
writeFileSync(join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// 3. Service worker.
//    - Cache nommé d'après le build : chaque déploiement repart d'un cache
//      neuf, l'ancien est supprimé à l'activation (pas de version bloquée).
//    - Pages (navigations) : réseau d'abord, la dernière page connue hors
//      ligne. Le HTML n'est donc jamais servi périmé quand le réseau répond.
//    - Fichiers hachés (/_expo/static/, /assets/) : cache d'abord, ils ne
//      changent jamais de contenu sous un même nom.
//    - Tout le reste du même domaine : réseau d'abord.
//    - Rien d'un autre domaine n'est touché : ni Supabase (session, profil),
//      ni les workers de données, ni les photos des sorties.
//    - Seules les réponses 200 du même domaine sont gardées : une page de
//      repli SPA renvoyée à la place d'un JS disparu n'entre pas en cache.
const sw = `// Généré par scripts/pwa-postbuild.mjs — build ${versionBuild}
const CACHE = 'papa-parfait-${versionBuild}';
const HACHES = /^\\/(_expo\\/static|assets)\\//;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest'])).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(
    ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
  )).then(() => self.clients.claim()));
});

function garder(req, res) {
  if (res && res.ok && res.type === 'basic') {
    const copie = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copie)).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then((res) => garder(req, res))
        .catch(() => caches.match(req).then((r) => r || caches.match('/'))),
    );
    return;
  }
  if (HACHES.test(url.pathname)) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => garder(req, res))));
    return;
  }
  e.respondWith(fetch(req).then((res) => garder(req, res)).catch(() => caches.match(req)));
});
`;
writeFileSync(join(dist, 'sw.js'), sw);

// 4. Injection dans index.html.
html = html
  .replace(/<html[^>]*>/, '<html lang="fr">')
  // Gabarit Expo : attribut JSX resté tel quel, ignoré par les navigateurs.
  .replace(/\s*<meta httpEquiv="X-UA-Compatible"[^>]*>/, '')
  .replace(/You need to enable JavaScript to run this app\./, 'Papa Parfait a besoin de JavaScript pour fonctionner. Active-le dans ton navigateur.');

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const tete = `
    <meta name="theme-color" content="${THEME}" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="apple-mobile-web-app-title" content="${NOM}" />
    <meta name="description" content="${attr(DESCRIPTION)}" />
    <!-- L'app n'est pas la vitrine : c'est le site qui doit être indexé, sinon
         les deux se font concurrence sur la même promesse et c'est une adresse
         workers.dev qui capte la marque. Cette balise couvre aussi les URL
         inconnues : le worker sert index.html pour tout chemin non trouvé
         (routage SPA), donc chaque soft-404 hérite du noindex.
         « follow » est conservé : les liens sortants gardent leur valeur.
         Décidé le 24 septembre 2026, voir docs/papa-parfait/brief-cowork-seo.md. -->
    <meta name="robots" content="noindex, follow" />
    <!-- Aperçu du lien partagé (WhatsApp, SMS, Messenger…). URL absolues
         obligatoires : WhatsApp ignore les chemins relatifs. -->
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${NOM}" />
    <meta property="og:locale" content="fr_FR" />
    <meta property="og:title" content="${NOM}" />
    <meta property="og:description" content="${attr(DESCRIPTION)}" />
    <meta property="og:url" content="${ORIGINE}/" />
    <meta property="og:image" content="${ORIGINE}${imagePartage.chemin}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="${imagePartage.largeur}" />
    <meta property="og:image:height" content="${imagePartage.hauteur}" />
    <meta property="og:image:alt" content="${NOM}" />
    <meta name="twitter:card" content="${imagePartage.grande ? 'summary_large_image' : 'summary'}" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
`;
html = html.replace('</head>', `${tete}  </head>`);

// Le contenu exact de ce script est haché pour la CSP : ne pas le reformater
// sans relancer le build (le hash est recalculé automatiquement).
const scriptSW = `
      if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
          navigator.serviceWorker.register('/sw.js').catch(() => {});
        });
      }
    `;
html = html.replace('</body>', `\n    <script>${scriptSW}</script>\n  </body>`);
const hashScriptSW = createHash('sha256').update(scriptSW, 'utf8').digest('base64');

writeFileSync(indexPath, html);

// 5. Politique de confidentialité en page statique.
//    Google Play exige une URL publique ; on la génère depuis le Markdown pour
//    qu'il n'existe qu'une seule version du texte (docs/politique-confidentialite.md).
//    L'app étant une SPA, la page vit dans son propre dossier pour ne pas être
//    avalée par le routage « tout vers index.html ».
//    Écrite à deux endroits : `confidentialite.html` et
//    `confidentialite/index.html`. Cloudflare sert /confidentialite (200) et
//    redirige /confidentialite.html vers /confidentialite (307).
//    Polices : celles que l'export embarque déjà (même domaine). Pas de Google
//    Fonts : une page de confidentialité qui envoie l'IP du lecteur à Google,
//    c'est le mauvais exemple — et la CSP reste « self ».
const mdPath = join(racine, 'docs', 'politique-confidentialite.md');
if (!existsSync(mdPath)) stop(`${mdPath} introuvable : /confidentialite serait absente (Google Play l'exige).`);
const md = readFileSync(mdPath, 'utf8');
const pageHtml = pageConfidentialite(md, policesEmbarquees());
mkdirSync(join(dist, 'confidentialite'), { recursive: true });
writeFileSync(join(dist, 'confidentialite', 'index.html'), pageHtml);
writeFileSync(join(dist, 'confidentialite.html'), pageHtml);

// 6. robots.txt réel.
//    Sans ce fichier, le routage SPA répond « 200 + page de l'app » à
//    /robots.txt : un crawler reçoit du HTML là où il attend des directives.
//    On autorise volontairement le parcours : c'est la balise `noindex` de
//    index.html qui sort l'app de l'index, et un robot ne peut la lire que s'il
//    a le droit de charger la page. Un `Disallow: /` ferait l'inverse de ce
//    qu'on cherche — l'URL resterait indexée, sans même son titre.
const robots = `User-agent: *
Allow: /

# L’application est volontairement hors index (meta robots noindex).
# La vitrine, c’est le site. Seule /confidentialite reste indexable :
# Google Play exige une URL publique accessible.
`;
writeFileSync(join(dist, 'robots.txt'), robots);

// 7. En-têtes HTTP (_headers, format Cloudflare).
//    Cloudflare sert sinon tout en « max-age=0, must-revalidate », y compris
//    le bundle haché de 230 Ko, sans aucun en-tête de sécurité.
//    Règle Cloudflare : la première règle qui pose un en-tête le remplace,
//    les suivantes l'ajoutent — d'où Cache-Control seulement dans les règles
//    ciblées, jamais dans « /* ».
const origineDe = (u) => { try { return new URL(u).origin; } catch { return null; } };
const connect = new Set([
  "'self'",
  WORKER_DEFAUT,
  'https://papa-tribu.loumiwassim.workers.dev',
  'https://*.supabase.co',
  'wss://*.supabase.co',
]);
for (const v of [process.env.EXPO_PUBLIC_WORKER_URL, process.env.EXPO_PUBLIC_SUPABASE_URL]) {
  const o = v && origineDe(v);
  if (o) connect.add(o);
}
const csp = [
  "default-src 'self'",
  `script-src 'self' 'sha256-${hashScriptSW}'`,
  // react-native-web injecte ses styles dans des balises <style>.
  "style-src 'self' 'unsafe-inline'",
  // Photos des sorties : hébergées chez les organisateurs, domaines variables.
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${[...connect].join(' ')}`,
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const enTetes = `# Généré par scripts/pwa-postbuild.mjs — ne pas éditer dans dist/.
/*
  Content-Security-Policy: ${csp}
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(self), camera=(), microphone=(), payment=(), usb=()

/_expo/static/*
  Cache-Control: public, max-age=31536000, immutable

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/sw.js
  Cache-Control: no-cache
`;
writeFileSync(join(dist, '_headers'), enTetes);
// metadata.json (Expo) n'a rien à faire en ligne.
writeFileSync(join(dist, '.assetsignore'), 'metadata.json\n');

// 8. Vérification finale : ce qui doit être en ligne l'est.
const attendus = [
  'index.html', 'manifest.webmanifest', 'sw.js', 'robots.txt', '_headers',
  'confidentialite/index.html', 'confidentialite.html',
  'icons/pwa-192.png', 'icons/pwa-512.png', 'icons/pwa-512-maskable.png', 'icons/apple-touch-icon.png',
];
for (const f of attendus) if (!existsSync(join(dist, f))) erreurs.push(`fichier manquant : ${f}`);
const final = readFileSync(indexPath, 'utf8');
for (const [repere, quoi] of [
  ['<html lang="fr">', 'langue fr'],
  ['content="noindex, follow"', 'noindex'],
  ['rel="manifest"', 'lien manifest'],
  ['property="og:image"', 'image de partage'],
  ["register('/sw.js')", 'enregistrement du service worker'],
]) if (!final.includes(repere)) erreurs.push(`index.html sans ${quoi}`);
if (!/<script src="\/_expo\/static\/js\/web\/[^"]+\.js"/.test(final)) erreurs.push('index.html ne charge aucun bundle');
if (!pageHtml.includes('content="index, follow"')) erreurs.push('/confidentialite non indexable');
if (!pageHtml.includes('id="supprimer-ton-compte"')) avertir('/confidentialite sans section « Supprimer ton compte » : l\'URL de suppression donnée à Google Play n\'aurait pas de cible.');
if (erreurs.length) stop(erreurs.join(' ; '));

console.log(`PWA post-build OK (${relative(process.cwd(), dist) || '.'}) : build ${versionBuild}, origine ${ORIGINE}.`);
console.log('  manifest, sw.js, icônes, meta + Open Graph, robots.txt, _headers et /confidentialite écrits.');
console.log(`  ${redirectionsEvitees} chemin(s) d'asset « @ » réécrits en « %40 » (redirections 307 évitées).`);

// ————————————————————————————————————————————————————————————————

function listerFichiers(dossier) {
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => (
    e.isDirectory() ? listerFichiers(join(dossier, e.name)) : [join(dossier, e.name)]
  ));
}

/** Largeur et hauteur d'un PNG, lues dans l'en-tête IHDR. */
function taillePng(chemin) {
  const b = readFileSync(chemin);
  if (b.toString('ascii', 1, 4) !== 'PNG') stop(`${chemin} n'est pas un PNG.`);
  return { largeur: b.readUInt32BE(16), hauteur: b.readUInt32BE(20) };
}

/** URL des polices de la charte embarquées par l'export (noms hachés). */
function policesEmbarquees() {
  const toutes = listerFichiers(join(dist, 'assets'))
    .map((f) => `/${relative(dist, f).split(sep).join('/')}`.replace(/@/g, '%40'));
  const trouver = (nom) => toutes.find((u) => u.includes(nom)) || null;
  const polices = {
    saira700: trouver('SairaCondensed_700Bold'),
    saira800: trouver('SairaCondensed_800ExtraBold'),
    plex400: trouver('IBMPlexSans_400Regular'),
    plex600: trouver('IBMPlexSans_600SemiBold'),
  };
  if (Object.values(polices).some((v) => !v)) avertir('polices de la charte introuvables dans l\'export : /confidentialite utilisera les polices système.');
  return polices;
}

/** Ancre d'un titre : « Supprimer ton compte » → supprimer-ton-compte. */
function ancre(titre) {
  return titre.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** Échappe le HTML : le Markdown est à nous, mais on ne prend pas le risque. */
function echapper(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Gras, italique, liens nus, e-mails — le strict nécessaire de ce document. */
function enLigne(s) {
  return echapper(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
    .replace(/\b([\w.+-]+@[\w-]+\.[\w.]+)\b/g, '<a href="mailto:$1">$1</a>')
    .replace(/\b(www\.[\w.-]+)\b/g, '<a href="https://$1" rel="noopener">$1</a>');
}

/** Markdown minimal → HTML, charte « Cockpit clair ». */
function pageConfidentialite(markdown, polices) {
  const corps = [];
  let paragraphe = [];
  let liste = [];
  const viderParagraphe = () => {
    if (paragraphe.length) corps.push(`<p>${enLigne(paragraphe.join(' '))}</p>`);
    paragraphe = [];
  };
  const viderListe = () => {
    if (liste.length) corps.push(`<ul>${liste.map((li) => `<li>${enLigne(li)}</li>`).join('')}</ul>`);
    liste = [];
  };
  for (const brute of markdown.split(/\r?\n/)) {
    const ligne = brute.trim();
    if (!ligne) { viderParagraphe(); viderListe(); continue; }
    if (ligne.startsWith('## ')) {
      viderParagraphe(); viderListe();
      // id stable : l'URL …/confidentialite#supprimer-ton-compte est donnée à Google Play.
      corps.push(`<h2 id="${ancre(ligne.slice(3))}">${enLigne(ligne.slice(3))}</h2>`);
    } else if (ligne.startsWith('# ')) {
      viderParagraphe(); viderListe();
      corps.push(`<h1>${enLigne(ligne.slice(2))}</h1>`);
    } else if (ligne.startsWith('- ')) {
      viderParagraphe();
      liste.push(ligne.slice(2));
    } else if (liste.length && !paragraphe.length) {
      // Suite d'une puce repliée sur plusieurs lignes : elle appartient au
      // dernier point, pas à un nouveau paragraphe.
      liste[liste.length - 1] += ` ${ligne}`;
    } else {
      viderListe();
      paragraphe.push(ligne);
    }
  }
  viderParagraphe();
  viderListe();

  const faceFont = (famille, poids, url) => (url
    ? `  @font-face { font-family: "${famille}"; font-weight: ${poids}; font-display: swap; src: url("${url}") format("truetype"); }\n`
    : '');
  const fontes = faceFont('Saira Condensed', 700, polices.saira700)
    + faceFont('Saira Condensed', 800, polices.saira800)
    + faceFont('IBM Plex Sans', 400, polices.plex400)
    + faceFont('IBM Plex Sans', 600, polices.plex600);

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Politique de confidentialité — ${NOM}</title>
<meta name="description" content="Politique de confidentialité de l'application ${NOM} : données collectées, finalités, durées de conservation et droits." />
<meta name="theme-color" content="${THEME}" />
<meta name="robots" content="index, follow" />
<link rel="canonical" href="${ORIGINE}/confidentialite" />
<link rel="icon" href="/favicon.ico" />
<style>
${fontes}  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: ${FOND}; color: #1B1815;
    font-family: "IBM Plex Sans", system-ui, sans-serif;
    font-size: 16px; line-height: 1.6;
  }
  .page { max-width: 720px; margin: 0 auto; padding-inline: 20px; padding-block: 0 64px; }
  header {
    background: #1B1815; color: #F4EFE6;
    margin-inline: -20px; padding: 22px 20px;
  }
  header .marque {
    font-family: "Saira Condensed", "Arial Narrow", sans-serif; font-weight: 800;
    font-size: 30px; line-height: 1; text-transform: uppercase; letter-spacing: -0.3px;
  }
  header .sous {
    font-size: 11px; font-weight: 600; letter-spacing: 0.8px; text-transform: uppercase;
    color: #FF8A00; margin-top: 4px;
  }
  h1 {
    font-family: "Saira Condensed", "Arial Narrow", sans-serif; font-weight: 800;
    font-size: 34px; line-height: 1.05; margin: 28px 0 4px; text-wrap: balance;
  }
  h2 {
    font-family: "Saira Condensed", "Arial Narrow", sans-serif; font-weight: 700;
    font-size: 15px; letter-spacing: 0.5px; text-transform: uppercase;
    margin: 32px 0 8px; padding-bottom: 6px; border-bottom: 2px solid #1B1815;
  }
  p, li { color: #5C554B; }
  p em { color: #8B8375; font-style: normal; font-size: 14px; }
  strong { color: #1B1815; font-weight: 600; }
  ul { padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
  a { color: #A85400; }
  a:focus-visible { outline: 2px solid #FF8A00; outline-offset: 2px; }
  footer {
    margin-top: 40px; padding-top: 14px; border-top: 1px solid #D7CFC0;
    font-size: 13px; color: #8B8375;
  }
</style>
</head>
<body>
<header><div class="marque">${NOM}</div><div class="sous">Le QG des papas</div></header>
<main class="page">
${corps.join('\n')}
<footer><a href="/">Retour à l'application</a></footer>
</main>
</body>
</html>
`;
}
