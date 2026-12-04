# « Ma journée » — appli de bureau de pilotage quotidien

Date : 2026-12-04 · Statut : design validé en brainstorming, spec à relire par Wassim

## But

Une appli Windows qui s'ouvre le matin et montre en un écran ce qui compte
aujourd'hui : agenda, mails à traiter, argent, relances clients. Lecture seule :
chaque ligne ouvre la bonne page (Calendar, Gmail, Qonto, Notion) dans le
navigateur. Aucune écriture, aucun envoi.

Complément du Cockpit web existant (`cockpit.html`, analyse contrats /
trésorerie / objectifs), pas un remplaçant. Un lien « Ouvrir le Cockpit » est
présent dans l'en-tête.

## Décisions prises

| Sujet | Choix | Raison |
|---|---|---|
| Périmètre | Pilotage de la journée, 4 blocs | Sert tous les jours |
| Actions | Afficher + liens, pas d'écriture | Livraison rapide, zéro risque d'envoi |
| Rapport au Cockpit | Nouvel écran dédié | Ne pas alourdir l'outil d'analyse |
| Récupération des données | Appli locale autonome, pas de serveur | Choix de Wassim |
| Framework | Electron | Tout en JS/Node, SDK officiels, rien à installer |

## Architecture

Code : `apps/ma-journee/`.

```
apps/ma-journee/
  package.json
  main.js              processus principal : fenêtre, IPC, démarrage Windows
  preload.js           pont IPC minimal (contextIsolation activé)
  src/coffre.js        lecture/écriture des clés chiffrées (safeStorage)
  src/sources/
    agenda.js          Google Calendar
    mails.js           Gmail
    argent.js          Qonto
    relances.js        Notion
  src/google-auth.js   connexion OAuth Google (appli de bureau, redirection loopback)
  ui/index.html        les 4 blocs
  ui/reglages.html     saisie des accès
  ui/app.js, ui/style.css
  tests/               un fichier de test par source
```

- **Seul le processus principal appelle les API.** La fenêtre n'a pas accès à
  Node ni aux clés ; elle demande `charger(source)` via IPC et reçoit des données
  déjà mises en forme.
- **Contrat commun des sources** : `charger(cles, maintenant) → Promise<{ statut:
  "ok" | "erreur", elements: Ligne[], resume?: object, erreur?: string }>`.
  `maintenant` est injecté pour tester les calculs de dates.
  `Ligne = { titre, detail, date?, alerte?: "rouge" | "orange", lien }`.
- **Chargement** : au démarrage et sur ↻, les 4 sources en parallèle
  (`Promise.allSettled`). Une source en panne n'affecte pas les autres.
- **Cache** : dernier résultat réussi de chaque source enregistré localement
  (fichier JSON dans le dossier de données de l'appli), affiché avec l'heure
  de lecture si la source échoue ensuite.
- **Démarrage avec Windows** : case dans Réglages
  (`app.setLoginItemSettings`).
- **Liens** : ouverts par `shell.openExternal`, uniquement si l'URL commence
  par `https://` et appartient aux domaines attendus (google.com, qonto.com,
  notion.so).

## Accès (écran Réglages, configuration unique)

Clés chiffrées par Windows (`safeStorage`, DPAPI), stockées dans le dossier de
données de l'appli. Jamais dans le dépôt, jamais en clair sur disque.

- **Google** (Calendar + Gmail) : projet Google Cloud de Wassim, identifiant
  OAuth « Application de bureau », portées `calendar.readonly` et
  `gmail.readonly`. Connexion via le navigateur, redirection vers un port local.
  Le jeton de rafraîchissement est stocké dans le coffre.
  **Attention** : un projet en statut « Test » voit ses jetons expirer au bout
  de 7 jours. Passer l'écran de consentement en « Production » sans
  vérification (avertissement « appli non validée » à la connexion, accepté
  pour un usage personnel).
- **Qonto** : identifiant d'organisation + clé secrète API (paramètres Qonto),
  envoyés dans l'en-tête `Authorization: <identifiant>:<clé>`.
- **Notion** : jeton d'intégration interne, partagé avec les bases
  « Pilotage 26/27 » et « Suivi contrats ».

Bouton « Tester » par accès dans Réglages : un appel de lecture minimal, avec un
résultat OK / message d'erreur.

## Contenu des blocs

### 1. Agenda (Google Calendar, agenda principal)
- Événements d'aujourd'hui (fuseau Europe/Paris) : heure de début, titre, lieu.
- Pied de bloc : premier événement de demain.
- Lien : `htmlLink` de l'événement.

### 2. Mails (Gmail)
- Requête : `in:inbox is:unread category:primary newer_than:3d`, 10 maximum,
  du plus récent au plus ancien.
- Affiche : expéditeur, objet, date relative.
- Lien : `https://mail.google.com/mail/u/0/#inbox/<threadId>`.
- Résumé : nombre total de non lus correspondant à la requête.

### 3. Argent (Qonto)
- **Virements reçus** : transactions créditrices des 7 derniers jours
  (`side=credit`, statut réglé), montant + contrepartie.
- **CA encaissé du mois** : somme des crédits réglés du mois civil en cours.
  Libellé exact : « Encaissé ce mois (crédits Qonto) ».
- **Factures non soldées** : factures clients Qonto non payées, triées par
  retard décroissant, avec retard en jours (`alerte: "rouge"` au-delà de 30 j).
  Règle : on ne se fie jamais au statut « payée » seul. Une facture n'est
  classée « impayée » que si aucun crédit Qonto ne lui correspond (même montant
  TTC, contrepartie dont le nom contient celui du client, crédit postérieur à
  l'émission). Un crédit qui correspond fait afficher « payée (virement du
  JJ/MM) » au lieu de « impayée ».
- Hors V1 : Banque Populaire (pas d'accès local identifié). Le bloc l'indique
  en pied : « BP non lue ».

### 4. Relances (Notion)
Base « Pilotage 26/27 » (champs : `Client`, `Statut`, `Début`, `Durée mois`,
`Relance`, `RDV prévu`, `Montant HT`) :
- `Relance` ≤ aujourd'hui → ligne « À relancer », rouge si en retard.
- `RDV prévu` dans les 7 prochains jours.
- Échéance de contrat = `Début` + `Durée mois` ; affichée si elle tombe dans les
  45 prochains jours (orange), ou si elle est passée de moins de 15 jours (rouge).
  Lignes sans `Début` ou sans `Durée mois` ignorées pour ce calcul.

Base « Suivi contrats » :
- Fiches dont le titre commence par « BNI — commission » et qui ne sont pas
  closes. Libellé repris tel quel (jamais « renouvellement »).

Lien : URL de la page Notion.

**À vérifier au début de l'implémentation** : identifiant de la base
« Suivi contrats », nom de son champ de statut, et la valeur qui signifie
« clos » ; dans « Pilotage 26/27 », les valeurs de `Statut` qui marquent une
ligne terminée ou perdue (à exclure des relances), à lire dans la base réelle. La spec ne les fixe pas, ils ne sont pas dans le dépôt. Si on ne les
trouve pas, la ligne BNI est retirée de la V1 plutôt que devinée.

## Interface

- Une fenêtre, en-tête : date du jour, heure de la dernière mise à jour, ↻,
  « Ouvrir le Cockpit », ⚙ Réglages.
- Grille 2 × 2 : Agenda, Mails, Argent, Relances. Chaque bloc a un compteur dans
  son titre.
- Bloc en erreur : grisé, message clair avec action (« Qonto : clé refusée →
  Réglages »), dernières données en cache avec leur heure.
- Bloc vide : message explicite (« Aucun RDV aujourd'hui »).
- Premier lancement sans accès configuré : ouvre Réglages.

## Tests

- Tests unitaires par source (`node --test`), API simulées par de fausses
  réponses enregistrées en fichiers JSON ; aucun appel réel.
- Cas couverts : calcul d'échéance (fin de mois, durée absente), retard de
  facture, rapprochement facture ↔ virement (correspondance, montant différent,
  client différent, virement antérieur), filtrage de dates en Europe/Paris,
  réponses d'erreur (401, 429, réseau coupé) transformées en `statut: "erreur"`.
- Vérification manuelle avant livraison : lancement de l'appli avec les vrais
  accès de Wassim, capture d'écran des 4 blocs.

## Hors périmètre V1

Écriture (brouillons de relance, création de factures, mise à jour Notion),
Banque Populaire, version téléphone, notifications, installateur signé.
