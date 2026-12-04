# Plan d'implémentation — « Ma journée »

Spec : `docs/superpowers/specs/2026-12-04-ma-journee-design.md` (validée le 2026-12-04).

## Règles du chantier

- Dossier : `apps/ma-journee/`. Aucun workflow GitHub ne surveille ce chemin :
  un push ne déploie rien pour l'appli.
- Tests d'abord pour toute logique (dates, filtres, rapprochement) : écrire le
  test, le voir échouer, écrire le code, le voir passer.
- Tests : `node --test` (Node 24 installé, aucune dépendance de test).
- Aucun appel réel aux API dans les tests : fausses réponses en JSON dans
  `tests/fixtures/`. Les sources reçoivent `fetch` en paramètre pour être
  simulables.
- Commit à la fin de chaque tâche, en ne prenant que les fichiers de
  `apps/ma-journee/` (et le plan si mis à jour). Pas de push sans accord.
- Aucun chiffre inventé : toute valeur affichée vient d'une API.

## Contrat commun

```js
// chaque source : src/sources/<nom>.js
export async function charger({ cles, maintenant, fetch }) {
  // → { statut: "ok", elements: Ligne[], resume: {...} }
  // → { statut: "erreur", elements: [], erreur: "Qonto : clé refusée → Réglages" }
}
// Ligne = { titre, detail, date?, alerte?: "rouge" | "orange", lien }
```

Les erreurs ne sont jamais levées hors de `charger` : toujours transformées en
`statut: "erreur"` avec un message lisible (401/403 → « accès refusé →
Réglages », 429 → « trop de requêtes, réessaie dans une minute », réseau →
« pas de connexion »). Utilitaire commun `src/sources/erreurs.js`.

---

## Tâche 0 — Vérifications Notion ✅ faite le 2026-12-04

Bases, champs et décisions d'exclusion relevés et consignés dans
`apps/ma-journee/README.md` (section « Bases Notion »). « Suivi contrats »
n'a pas de champ statut : les commissions BNI se filtrent sur `Type` et
s'affichent en deux étapes (à facturer, puis en attente de paiement).

## Tâche 1 — Squelette

- `package.json` : `"type": "module"`, scripts `start` (`electron .`), `test`
  (`node --test tests/`). Dépendance de dev : `electron`.
- `.gitignore` : `node_modules/`, `dist/`.
- `main.js` minimal : une fenêtre qui charge `ui/index.html`,
  `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- Vérification : `npm start` ouvre une fenêtre vide. `npm test` passe (0 test).
- Commit : « Ma journée : squelette Electron ».

## Tâche 2 — Utilitaires de dates (Europe/Paris)

`src/dates.js`, testé dans `tests/dates.test.js`. Fonctions :
- `jourParis(date)` → `"AAAA-MM-JJ"` de la date en heure de Paris.
- `debutEtFinJourParis(date)` → `{ debut, fin }` en ISO, pour les requêtes
  Calendar.
- `ajouterMois("AAAA-MM-JJ", n)` → date, en bornant au dernier jour du mois
  (31/01 + 1 mois = 28/02 ou 29/02).
- `joursEntre(a, b)` → entier (b − a, en jours calendaires Paris).

Cas de test à écrire d'abord : passage à l'heure d'été (29/03/2026),
23 h 30 UTC qui tombe le lendemain à Paris, 31/01 + 1 mois, 30/11 + 3 mois,
année bissextile 2028.

Commit : « Ma journée : utilitaires de dates Paris ».

## Tâche 3 — Source Relances (Notion)

`src/sources/relances.js`, fixtures `tests/fixtures/notion-pilotage.json` et
`tests/fixtures/notion-suivi.json` (forme réelle d'une réponse
`POST /v1/databases/{id}/query`, valeurs fictives).

En-têtes : `Authorization: Bearer <jeton>`, `Notion-Version: 2022-06-28`
(comme `workers/pilotage-notion-worker`). Pagination via `next_cursor`.

Logique pure `extraireRelances(pages, maintenant)` et `extraireCommissions(pages)` testée seule :
- `Relance` ≤ aujourd'hui → « À relancer », `alerte: "rouge"` si < aujourd'hui.
- `RDV prévu` dans [aujourd'hui, +7 j].
- Échéance = `ajouterMois(Début, Durée mois)` : dans [aujourd'hui, +45 j] →
  orange ; dans [−15 j, aujourd'hui[ → rouge ; `Début` ou `Durée mois` absent →
  ignoré.
- Lignes ignorées : `Statut` ∈ { Terminé, Config, Membre BNI, Prospect BNI,
  Activité BNI } ou `Étape` = Perdu (listes en constantes, voir README).
- BNI (« Suivi contrats ») : `Type` = « Commission BNI » ; ` Facture envoyée`
  décochée → « à facturer » ; cochée et ` Paiement OK` vide → « en attente de
  paiement » ; ` Paiement OK` renseigné → non affichée. Noms de champs avec
  espace initiale. Libellé « BNI — commission <Clients> ».
- Tri : rouge, puis orange, puis par date.

Tests : un cas par règle, plus réponse 401 → `statut: "erreur"`.

Commit : « Ma journée : source Relances (Notion) ».

## Tâche 4 — Source Argent (Qonto)

`src/sources/argent.js`. API `https://thirdparty.qonto.com/v2`, en-tête
`Authorization: <identifiant>:<clé secrète>`.

**Avant de coder** : relire la doc officielle de l'API Qonto pour fixer les
paramètres exacts (liste des comptes, transactions par compte avec
`side=credit` et `status=completed`, filtre de dates, factures clients et leur
champ de statut). Les noter dans le README. Ne rien supposer.

Logique pure testée seule :
- `encaisseDuMois(credits, maintenant)` : somme des crédits réglés du mois civil
  Paris. Montants en centimes entiers pour éviter les erreurs d'arrondi.
- `virementsRecents(credits, maintenant)` : 7 derniers jours, du plus récent.
- `rapprocher(factures, credits)` : pour chaque facture non soldée, cherche un
  crédit de même montant TTC, contrepartie contenant le nom du client
  (comparaison sans accents ni casse), daté après l'émission. Trouvé → « payée
  (virement du JJ/MM) » ; sinon → impayée avec retard en jours, rouge > 30 j.
  Un crédit ne peut servir qu'une fois.

Tests : correspondance, montant différent, client différent, virement antérieur
à la facture, deux factures identiques pour un seul virement, mois à cheval.

Pied de bloc fixe : « BP non lue ».

Commit : « Ma journée : source Argent (Qonto) ».

## Tâche 5 — Source Agenda (Google Calendar)

`src/sources/agenda.js`. `GET /calendar/v3/calendars/primary/events` avec
`timeMin`/`timeMax` du jour Paris, `singleEvents=true`, `orderBy=startTime`.
Second appel pour demain, `maxResults=1`.

Logique pure `formaterEvenements(items)` : heure (ou « Toute la journée »),
titre (« (sans titre) » si vide), lieu, lien `htmlLink`.

Tests : événement à la journée, sans titre, sans lieu, liste vide.

Commit : « Ma journée : source Agenda ».

## Tâche 6 — Source Mails (Gmail)

`src/sources/mails.js`. `GET /gmail/v1/users/me/messages` avec
`q=in:inbox is:unread category:primary newer_than:3d`, `maxResults=10`, puis
`messages.get` avec `format=metadata` et `metadataHeaders=From,Subject,Date`
pour chacun, **à la suite** (pas en rafale).

Logique pure `formaterMail(message)` : nom de l'expéditeur (sans l'adresse si
un nom existe), objet (« (sans objet) »), date relative, lien
`https://mail.google.com/mail/u/0/#inbox/<threadId>`. Résumé :
`resultSizeEstimate`, affiché « environ N » (c'est une estimation de Gmail).

Tests : expéditeur avec nom / sans nom, objet encodé (=?UTF-8?…), liste vide.

Commit : « Ma journée : source Mails ».

## Tâche 7 — Coffre et connexion Google

- `src/coffre.js` : `lire()`, `ecrire(cles)`. Chiffrement
  `safeStorage.encryptString`, fichier `cles.bin` dans `app.getPath("userData")`.
  Refus d'écrire si `safeStorage.isEncryptionAvailable()` est faux (message
  clair, pas de repli en clair). Le chiffrement passe par un paramètre
  injectable pour tester l'aller-retour sans Electron.
- `src/google-auth.js` : OAuth « appli de bureau » avec PKCE, serveur local
  temporaire sur `127.0.0.1` port aléatoire, ouverture du navigateur, échange
  du code, stockage du jeton de rafraîchissement dans le coffre.
  `jetonAcces()` rafraîchit au besoin. `invalid_grant` → erreur
  « Google : reconnecte-toi → Réglages ».
- Tests : aller-retour coffre, construction de l'URL d'autorisation (portées
  `calendar.readonly` + `gmail.readonly`, `access_type=offline`,
  `prompt=consent`), rafraîchissement simulé, `invalid_grant`.

Commit : « Ma journée : coffre chiffré et connexion Google ».

## Tâche 8 — Processus principal, IPC, cache

- `preload.js` : expose seulement `journee.charger(nom)`,
  `journee.chargerTout()`, `journee.ouvrir(url)`, `journee.reglages.*`.
- `main.js` :
  - `chargerTout` → `Promise.allSettled` sur les 4 sources ;
  - cache JSON par source dans `userData`, renvoyé avec `lu_a` si la source
    échoue ;
  - `ouvrir(url)` : `shell.openExternal` seulement si `https://` et domaine
    dans la liste (google.com, qonto.com, notion.so, et leurs sous-domaines) ;
  - démarrage avec Windows via `app.setLoginItemSettings` ;
  - une seule instance (`requestSingleInstanceLock`).
- Tests : filtre d'URL (domaines autorisés, `http://`, `javascript:`,
  `notion.so.exemple.com`), logique de cache (succès écrit, échec relit).

Commit : « Ma journée : IPC, cache et liens sécurisés ».

## Tâche 9 — Interface

- `ui/index.html` + `ui/app.js` + `ui/style.css` : en-tête (date, dernière mise
  à jour, ↻, « Ouvrir le Cockpit », ⚙), grille 2 × 2, compteur par bloc,
  états vide / erreur (grisé + message + heure du cache) / chargement.
- `ui/reglages.html` : champs Qonto, Notion (+ identifiants des bases), bouton
  « Connecter Google », bouton « Tester » par accès, case « Lancer avec
  Windows ».
- Premier lancement sans accès → Réglages.
- Content-Security-Policy stricte (pas de script externe, pas d'`eval`).
- Textes affichés via `textContent`, jamais `innerHTML` avec des données d'API.

Vérification : lancement avec les fixtures (mode `--demo` qui remplace
`fetch` par les fausses réponses) et capture d'écran.

Commit : « Ma journée : interface et réglages ».

## Tâche 10 — Essai réel et paquet

1. Wassim crée l'identifiant Google (guide pas à pas dans le README), passe
   le projet en « Production », saisit les accès Qonto et Notion dans Réglages.
2. Lancement réel ; contrôle bloc par bloc que les lignes correspondent à
   Calendar, Gmail, Qonto et Notion (quelques lignes comparées à la main).
3. Paquet Windows avec `electron-builder` (installateur NSIS non signé ;
   Windows SmartScreen affichera un avertissement au premier lancement).
4. README : installation, configuration des accès, que faire si un bloc est
   en erreur.

Commit : « Ma journée : paquet Windows et guide ».

## Ordre et dépendances

0 → 1 → 2 → (3, 4, 5, 6 dans n'importe quel ordre ; 5 et 6 testables sans
Google grâce aux fixtures) → 7 → 8 → 9 → 10.
