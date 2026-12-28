# Formulaire « Sécurité des données » (Data safety) — Papa Parfait

Réponses déduites du **code réel** le 15 novembre 2026 (`apps/on-sort/src`,
`apps/on-sort/supabase/schema.sql`, `workers/on-sort/src`), et non de la
politique de confidentialité. Définitions Google vérifiées le même jour sur
support.google.com/googleplay/android-developer/answer/10787469 :

- **Collecter** = « transmettre des données depuis l'app hors de l'appareil ».
- **Partager** = transférer à un **tiers**. Ne compte pas comme partage : un
  **prestataire** qui traite pour notre compte, un transfert demandé par
  l'utilisateur, des données entièrement anonymisées.
- **Position approximative** = zone **≥ 3 km²** ; **précise** = zone
  **< 3 km²**.

Les points marqués ⚠️ demandent une décision ou une vérification de Wassim
avant de valider le formulaire.

---

## Ce que l'app envoie réellement (relevé du code)

| Donnée | Quand | Où ça part | Fichier |
|---|---|---|---|
| Âge de l'enfant (0-5), coordonnées de la ville choisie **ou** position arrondie, date, rayon | à chaque top affiché, **sans compte** | worker `on-sort-poc` `/top` (URL de requête) ; le worker transmet lat/lon à Open-Meteo pour la météo | `src/api.js`, `workers/on-sort/src/meteo.js` |
| Position GPS arrondie au 0,01° | seulement après « Me localiser » (permission système) | idem `/top` | `src/position.js` |
| Nom d'étape (ouverture, top, garde, compte…) — aucun identifiant | à l'usage | worker `/mesure` (compteur par jour) | `src/mesure.js` |
| Étape, ville choisie (ou la plus proche), étiquettes `utm_*` du lien d'arrivée — aucun identifiant | à l'usage | worker `/usage` (totaux par jour, base D1, 25 mois) | `src/usage.js` |
| Motif « Pas pour nous » + titre de la sortie, ville, date, âge, distance — aucun identifiant | geste de l'utilisateur | worker `/retour` | `src/retours.js` |
| Identifiant aléatoire d'appareil (UUID tiré par l'app) + pilier voté | vote « Ça m'intéresse » sur un teaser | worker `/votes` | `src/votes.js` |
| Nom de ville demandée, e-mail facultatif, département | « Demander ma ville » | Supabase `demandes_ville` (ou worker `/ville-demande`) | `src/compte-api.js` |
| E-mail, mot de passe (haché par Supabase), identifiant de compte | création de compte (facultative) ou Google | Supabase Auth | `src/compte-api.js` |
| Prénom, âge de l'enfant, ville, département, choix alerte | compte créé | Supabase `profils` | `src/compte-api.js` |
| Sorties gardées (fiche publique allégée) | si compte connecté | Supabase `favoris` | `src/favoris.js` |

Rien d'autre : pas de SDK publicitaire, pas de Firebase, pas de Google
Analytics, pas de contacts, photos, fichiers, micro, caméra, ni position en
arrière-plan. Tout passe en HTTPS (`https://…workers.dev`, `https://…supabase.co`).

---

## Questions générales

| Question | Réponse |
|---|---|
| L'app collecte-t-elle ou partage-t-elle des types de données requis ? | **Oui** |
| Toutes les données sont-elles chiffrées en transit ? | **Oui** (HTTPS partout) |
| Fournissez-vous un moyen de demander la suppression des données ? | **Oui** — dans l'app (écran Compte, « Supprimer mon compte », fonction SQL `supprimer_mon_compte`) et par e-mail. ⚠️ La fonction SQL est livrée dans `supabase/schema.sql` mais **pas encore appliquée** dans Supabase : à appliquer et tester sur le build **avant** de cocher. |
| Méthodes de connexion | E-mail + mot de passe, et Google (OAuth via Supabase). Le compte est **facultatif**. |
| URL de suppression de compte (rubrique « Suppression des données ») | ⚠️ **N'existe pas encore.** Décision en attente : section ancrée dans `/confidentialite` ou page dédiée. Voir `checklist-publication.md`. |

---

## Types de données à déclarer

Pour chaque ligne : collectée / partagée, traitement éphémère, obligatoire ou
facultative, finalités.

### Position

| Type | Collectée | Partagée | Éphémère | Oblig. | Finalités |
|---|---|---|---|---|---|
| **Position approximative** | Oui | Non | Non | **Obligatoire** | Fonctionnalités de l'app |
| **Position précise** ⚠️ | Oui | Non | Non | Facultative | Fonctionnalités de l'app |

- *Approximative* : même sans GPS, l'app envoie les coordonnées de la **ville
  choisie** pour sortir le top. C'est une position au niveau de la ville,
  nécessaire au service → obligatoire.
- ⚠️ *Précise* : la position GPS est arrondie au **0,01°**, soit environ
  1,1 km × 0,74 km ≈ **0,8 km²** à la latitude de Rennes. C'est **sous le
  seuil de 3 km²** de Google : au sens du formulaire, c'est une position
  **précise**, même si la politique la dit « approximative (environ 1 km) ».
  De plus le manifeste contient `ACCESS_FINE_LOCATION` (ajoutée par
  `expo-location`). Recommandation : **déclarer « Position précise »,
  facultative**. Option alternative (code, hors lot A) : arrondir au 0,02°
  (≈ 3,3 km²) + bloquer `ACCESS_FINE_LOCATION` + tester sur téléphone, puis
  ne déclarer que l'approximative.
- *Éphémère : Non* — le worker met la réponse `/top` en cache Cloudflare avec
  l'URL (qui contient les coordonnées) comme clé ; ce n'est pas un pur
  traitement en mémoire.
- *Partagée : Non* — le worker transmet lat/lon à **Open-Meteo** pour la
  prévision. Open-Meteo agit comme prestataire du service (requête technique,
  sans identifiant) → exclusion « prestataire ». ⚠️ À confirmer par Wassim
  (Open-Meteo n'a pas de contrat de sous-traitance avec nous) ; si doute,
  cocher « partagée » avec la finalité « Fonctionnalités de l'app » est
  l'option la plus prudente.

### Informations personnelles

| Type | Collectée | Partagée | Éphémère | Oblig. | Finalités |
|---|---|---|---|---|---|
| **Nom** (prénom) | Oui | Non | Non | Facultative | Fonctionnalités, Gestion du compte |
| **Adresse e-mail** | Oui | Non | Non | Facultative | Gestion du compte, Communications du développeur ⚠️, Fonctionnalités |
| **ID utilisateur** (UUID du compte Supabase) | Oui | Non | Non | Facultative | Gestion du compte, Fonctionnalités |
| **Autres infos** (âge de l'enfant, 0-5 ans) | Oui | Non | Non | **Obligatoire** | Fonctionnalités de l'app, Personnalisation |

- E-mail « Communications du développeur » : seulement si l'**alerte du
  week-end** est active (`ALERTE_ACTIVE = false` aujourd'hui, case décochée
  par défaut). Tant qu'elle est éteinte, ne déclarer que Gestion du compte +
  Fonctionnalités (réponse à l'e-mail d'une demande de ville). ⚠️ À mettre à
  jour le jour où l'alerte s'allume.
- L'âge de l'enfant part **sans compte** à chaque top (`/top?age=`) : c'est
  pour ça qu'il est obligatoire. Google n'a pas de case « âge » : « Autres
  infos » (exemple cité : date de naissance) est la plus proche.
- Envoi des e-mails par Resend = prestataire → pas un partage.
- Connexion Google : Google **nous fournit** le nom et l'e-mail ; nous ne
  transférons rien à Google → pas un partage.

### Activité dans l'app

| Type | Collectée | Partagée | Éphémère | Oblig. | Finalités |
|---|---|---|---|---|---|
| **Interactions avec l'app** (étapes comptées, motifs « Pas pour nous », votes des teasers) | Oui | Non | Non | Facultative | Analyses, Fonctionnalités |
| **Autres actions** (sorties gardées synchronisées au compte) | Oui | Non | Non | Facultative | Fonctionnalités de l'app |
| **Autre contenu généré par l'utilisateur** (nom de ville demandée) | Oui | Non | Non | Facultative | Fonctionnalités de l'app |

- Les mesures `/mesure` et `/usage` sont des compteurs sans identifiant. Elles pourraient passer
  pour « anonymisées » et être omises ; on les déclare quand même, c'est la
  lecture la plus sûre et elles ne coûtent rien.

### Identifiants de l'appareil ou autres

| Type | Collectée | Partagée | Éphémère | Oblig. | Finalités |
|---|---|---|---|---|---|
| **ID de l'appareil ou autres** (UUID aléatoire tiré par l'app, `pp:appareil`) | Oui | Non | Non | Facultative | Fonctionnalités de l'app (un vote par appareil) |

Pas d'identifiant publicitaire, pas d'IMEI, pas d'Android ID lu par l'app.

### À déclarer « Non collecté »

Informations financières, santé et forme, messages, photos et vidéos, fichiers
audio, fichiers et documents, agenda, contacts, historique de navigation web,
diagnostics et plantages (aucun outil de crash installé), autres types.

---

## Écarts avec la politique de confidentialité à corriger (hors lot A)

La politique (`apps/on-sort/docs/politique-confidentialite.md`) est en cours
de reprise par un autre lot. Points à faire concorder avec ce formulaire :

1. « Position **approximative** (environ 1 km) » : vrai en langage courant,
   faux au sens Google (< 3 km²). Soit on reformule, soit on change
   l'arrondi (voir plus haut).
2. Open-Meteo reçoit la position arrondie : la politique dit « un service
   météo » interrogé par notre serveur — le nommer serait plus clair.
3. Suppression : la politique décrit seulement la demande par e-mail ; à
   compléter par le bouton dans l'app une fois la fonction SQL appliquée.

## Après chaque version

Revoir ce formulaire à chaque ajout d'une collecte (alerte du week-end
activée, Tribu, achats intégrés du Lot 5 — l'achat ajoutera « Historique des
achats »).
