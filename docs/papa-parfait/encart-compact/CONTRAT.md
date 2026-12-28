# Encart compact — contrat d'interface

Tenu par l'agent « Construction ». Source : `workers/on-sort/src/encart.js`
(bloc « Variante compacte »), routage dans `workers/on-sort/src/index.js`
(`servirEncart`), tests dans `workers/on-sort/tests/encart.test.js`.
État : **interface figée le 18/11/2026**, rien n'est déployé (pas de push).

## Routes

| Route | Réponse |
|---|---|
| `GET /encart?ville=&page=[&jour=]` | **inchangé** : encart classique, 200 HTML ou 204 vide/hors saison, `Cache-Control: public, max-age=10800` |
| `GET /encart?…&format=compact[&…]` | variante compacte, **toujours 200** HTML (sauf 400 si paramètre invalide) |
| `GET /encart.json?…` | variante compacte en JSON (`format` inutile : toujours compact) |

## Paramètres (variante compacte et JSON)

| Paramètre | Obligatoire | Valeurs | Défaut | Rôle |
|---|---|---|---|---|
| `ville` | oui | id de `src/villes.js` (`rennes`, `nantes`, `bordeaux`, `lille`, `paris`…) | — | ville du **calcul** du top (et `ville=` du lien app). Inconnue → 400 `ville_inconnue` |
| `page` | oui | clé de `PAGES` (`ce-week-end`, `aujourd-hui`, `noel`, `2-ans`…) | — | inconnue → 400 `page_inconnue` |
| `jour` | non | `dimanche` (page `ce-week-end`) | samedi | comme l'encart classique |
| `format` | non | `compact` | — | sur `/encart` seulement |
| `titre` | non | texte libre | libellé calculé | H2 ; caractères de contrôle retirés, espaces compactés, 80 car. max (puis 72 affichés), échappé |
| `gabarit` | non | `^[a-z0-9]+(-[a-z0-9]+)*$`, 30 car. max | valeur de `page` | 1er segment d'`utm_content`. Invalide → 400 `gabarit_invalide` |
| `position` | non | idem | `h1` | 2e segment. Invalide → 400 `position_invalide` |
| `zone` | non | idem | valeur de `ville` | 3e segment (ex. `france` sur les piliers). Invalide → 400 `zone_invalide` |
| `etat` | non | `chargement` | — | gabarit d'attente statique (squelette). Autre valeur → 400 `etat_invalide` |
| `fresh` | non | `1` | — | recalcul, comme ailleurs dans le worker |

Erreur 400 : corps JSON `{"error":"<code>"}`.

Lien vers l'app (cartes ET bouton, même URL) :
`https://papa-parfait-web.loumiwassim.workers.dev/?ville=<ville>&age=<0..5>&utm_source=papaparfait&utm_medium=site&utm_campaign=encart_app&utm_content=<gabarit>_<position>_<zone>&cta_position=encart_top`

Exemples :

| utm_content | URL d'appel |
|---|---|
| `noel_h1_rennes` | `/encart?ville=rennes&page=noel&format=compact&gabarit=noel&position=h1` |
| `ville_h1_rennes` | `/encart?ville=rennes&page=aujourd-hui&format=compact&gabarit=ville&position=h1` |
| `pilier_intro_france` | `/encart?ville=rennes&page=ce-week-end&format=compact&gabarit=pilier&position=intro&zone=france` |
| `pilier_fin_france` | `/encart?ville=rennes&page=ce-week-end&format=compact&gabarit=pilier&position=fin&zone=france` |

(À confirmer par Wassim : la ville de calcul et la page des piliers France.)

## États

| État | Quand | `data-pp-etat` | Contenu du milieu |
|---|---|---|---|
| `charge` | top non vide | `charge` | 1 ou 2 cartes ; avec 1 sortie, la 2e case est un lien « D'autres idées dans l'app, près de chez toi » (classe `pp-encart-c-suite`) |
| `chargement` | `etat=chargement` | `chargement` + `aria-busy="true"` | 2 cartes squelette (`pp-encart-c-squelette`, `aria-hidden="true"`) ; ne lit ni sources ni KV |
| `vide` | top vide ou hors saison | `vide` | « Pas encore de sortie repérée ici pour ce jour. » + « L'app en cherche près de chez toi, à l'âge de ton enfant. » |

Les trois états ont le même H2, le même bouton et « Gratuit, sans compte ».

## Gabarit (hauteurs fixes, px)

```
section.pp-encart.pp-encart--compact   cadre 2 px + marge interne 14 px (haut/bas)
└ div.pp-encart-c-corps                height:326px; overflow:hidden
  ├ h2.pp-encart-entete                height:44px (2 lignes : 18/22 px si ≤ 56 car., sinon 15/20 px)
  ├ ol.pp-encart-c-liste | div.pp-encart-c-vide   margin-top:10px; height:192px
  │  └ li.pp-encart-c-carte ×2         height:92px (2e : margin-top 7px + filet 1px)
  │     └ a.pp-encart-c-lien           titre 40 (2 × 20) · lieu 18 · tags 18 · source 16
  ├ p.pp-encart-cta                    margin-top:12px; height:44px (bouton : bord 2 + line-height 40)
  └ p.pp-encart-c-note                 margin-top:6px; height:18px
```

Hauteur hors tout attendue : **358 px** (326 + 2×14 + 2×2), dans les 3 états,
à 390 px comme sur ordinateur. Aucun élément à bord ou marge interne ne porte
de `height` : le résultat ne dépend pas du `box-sizing` du thème. À mesurer par
le banc : ce chiffre est le calcul, pas une mesure navigateur.

Attributs de la `section` : `data-pp-format="compact"`, `data-pp-etat`,
`data-pp-date` (date du contenu, Paris), `data-pp-date-sorties` (jour visé,
absent hors saison).

## En-têtes HTTP (compact et JSON)

| En-tête | Valeur |
|---|---|
| `Cache-Control` | `public, max-age=N`, N = min(3 h − âge de l'entrée en cache, secondes jusqu'à minuit à Paris), 1 au minimum |
| `X-Encart-Date` | date du contenu (jour de Paris du calcul), `YYYY-MM-DD` |
| `X-Encart-Date-Sorties` | jour visé par les sorties (absent hors saison) |
| `X-Encart-Etat` | `charge` / `chargement` / `vide` |
| `X-Encart-Calcule` | instant ISO du calcul (sert à recalculer `max-age` sur un service depuis le cache) |
| `X-Robots-Tag` | `noindex` |
| `Access-Control-Allow-Origin` | `*` (JSON : en-têtes CORS du worker, `src/cors.js`, avec `Vary: Origin`) |
| `Access-Control-Expose-Headers` | `X-Encart-Date, X-Encart-Etat, X-Encart-Date-Sorties` |

## Route JSON

```json
{
  "date": "2026-12-01",
  "dateSorties": "2026-12-05",
  "etat": "charge",
  "html": "<section class=\"pp-encart pp-encart--compact\" …</section>",
  "sorties": [
    { "titre": "…", "lieu": "Lieu, Ville · horaires", "tags": ["Dès 2 ans", "Gratuit"],
      "source": "Source : DATAtourisme, mise à jour le 01/10/2026", "lien": "https://…" }
  ]
}
```

`sorties` : 2 au plus, textes non coupés (le `html` est déjà coupé), `source`
peut valoir `null`. `etat=chargement` → `sorties: []`.

## Appel depuis Node (banc de contrôle)

Module ESM pur, sans réseau pour le rendu :

```js
import { rendreCompact, PAGES, lireOptionsCompact, HAUTEURS, LIMITES } from
  './workers/on-sort/src/encart.js';

const o = lireOptionsCompact(new URL('https://x/encart?ville=rennes&page=noel&format=compact&gabarit=noel'));
const html = rendreCompact({
  etat: 'charge',                 // 'charge' | 'chargement' | 'vide'
  ville: o.ville,                 // ou { id: 'rennes', nom: 'Rennes' }
  page: PAGES.noel,
  dateISO: '2026-12-05',          // null = hors saison (H2 sans date)
  aujourdhui: '2026-12-01',       // date du contenu (Paris) — sert à « ce samedi »
  age: 3,
  titre: null,                    // ou o.titre (déjà nettoyé) ; un texte brut est coupé à 72 car.
  utm: o.utm,                     // { gabarit, position, zone }
  top: [                          // format /top ; champs lus :
    { titre: 'Marionnettes', lieuNom: 'Les Champs Libres', ville: 'Rennes', horaires: '10h30',
      raisons: ['Dès 2 ans', 'Gratuit', 'À l’abri s’il pleut'], source: 'DATAtourisme', majLe: '2026-10-01' },
  ],
});
```

Autres exports utiles : `calculerEncartCompact(url, env, deps, maintenant)`
(même `deps` que `calculerEncart` : `lireParams`, `chargerSources`,
`lireSurcouche`, `appliquerSurcouche`), `servirEncartCompact(request, url,
env, ctx, deps, json, maintenant)`, `dateParis(d)`,
`secondesAvantMinuitParis(d)`, `dureeCacheCompact(d, ttl, age)`, `couper(t, max)`,
`lienAppCompact(villeId, age, utm)`, `sortieCompacte(ev)`.

Rendu de l'encart **classique** (pour la non-régression) : `rendre({ ville,
page, dateISO, aujourdhui, age, top })`, inchangé.

## wp_kses_post

Vérifié dans `wp-includes/kses.php` (wordpress-develop, branches `7.1` et
`trunk`, lues le 18/11/2026 ; papaparfait.fr annonce WordPress 7.1.4).
Propriétés utilisées, toutes dans `safe_style_css` : `border`, `border-top`,
`border-radius`, `padding`, `margin`, `background-color`, `color`,
`font-family`, `font-size`, `font-weight`, `line-height`, `text-align`,
`text-decoration`, `height`, `width`, `overflow`, `display`, `white-space`
(depuis WP 6.9), `opacity`, `list-style-type`, `flex-direction`,
`justify-content`. Aucune fonction CSS (`rgba()`…), aucun `\ ( & } = /*`.
Balises : `section div h2 ol li a strong span p`. Attributs : `class style
href data-* aria-hidden` (globaux de `_wp_add_global_attributes`).

**Retiré par kses** : `aria-busy` (absent des attributs globaux). Il ne
survit que si le squelette est injecté en JavaScript (hors kses), ou si le
site ajoute `aria-busy` à `section` via le filtre `wp_kses_allowed_html`.

**Absents de `safe_style_css`** (donc non utilisés) : `text-overflow`,
`-webkit-line-clamp`, `-webkit-box-orient`, `box-sizing`, `word-break`,
`overflow-wrap`. Les « … » sont posés côté serveur. CSS conseillée au thème :

```css
.pp-encart--compact .pp-encart-c-titre { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
.pp-encart--compact .pp-encart-c-lieu,
.pp-encart--compact .pp-encart-c-tags,
.pp-encart--compact .pp-encart-c-source { text-overflow:ellipsis; }
.pp-encart--compact .pp-encart-c-lien:focus-visible,
.pp-encart--compact .pp-encart-cta a:focus-visible { outline:2px solid #1B1815; outline-offset:-2px; }
```

## Limites de texte (caractères, estimées pour ~318 px utiles à 390 px)

H2 72 (grand corps ≤ 56), `titre` reçu 80, titre de sortie 64, lieu 38,
tags 44, mention de source 50 (nom raccourci, date de mise à jour gardée :
`Source : … · màj JJ/MM/AAAA`). Estimations, à valider par les captures.

## Mise à jour du 28/12/2026

- Les cartes ne portent plus les classes de l'encart classique (`pp-encart-sortie`,
  `-titre`, `-infos`, `-tags`, `-source`), que le site cible déjà : seulement `pp-encart-c-*`.
- Tags coupés sur une pastille entière. Bouton en 14 px, marge 4 px (tient à 360 px).
- `aria-busy` : présent dans la réponse, retiré par `wp_kses_post` (voir plus haut).
- Pages France (`zone=france`, ville de calcul `rennes`) : le H2 nomme toujours Rennes ; un
  `titre` qui l'oublie est précédé de « À Rennes : » (décision de Wassim, 28/12/2026).
