# Fiche Google Play — Papa Parfait

Préparée le 15 novembre 2026. Chaque promesse ci-dessous correspond à ce que
fait le code actuel (`apps/on-sort/src`, worker `on-sort`). Si une fonction
change, on corrige la fiche **avant** de publier.

Limites officielles vérifiées le 15/11/2026 sur l'aide Play Console
(support.google.com/googleplay/android-developer/answer/9866151) : description
courte 80 caractères ; icône 512 × 512 PNG 32 bits ≤ 1 Mo ; bannière
1024 × 500 JPEG ou PNG 24 bits sans transparence ; captures 2 minimum, 8 au
plus par type d'appareil. Limites de 30 caractères (titre) et 4 000 caractères
(description longue) : non affichées sur cette page, à reconfirmer dans la
console au moment de la saisie.

---

## Titre (30 caractères max)

**Retenu : `Papa Parfait : sorties enfants`** — 30 caractères pile.

Variantes si la console refuse ou si Wassim préfère :

| Titre | Longueur |
|---|---|
| `Papa Parfait, sorties 0-5 ans` | 29 |
| `Papa Parfait` (seul) | 12 |

Règles Google : pas d'emoji, pas de capitales criardes, pas de « n° 1 » ni
« gratuit » dans le titre.

## Description courte (80 caractères max)

**`Le top des sorties pour tes 0-5 ans, près de chez toi, météo comprise.`**
— 70 caractères.

## Description longue

> Vendredi soir. Demain il pleut peut-être, ta fille a 3 ans, et tu n'as
> aucune idée de quoi faire. Papa Parfait te sort le top des sorties du jour
> pour ton enfant, autour de toi, en quelques secondes.
>
> Entre papas, on se comprend : pas d'annuaire de 200 lignes à éplucher. Un
> top court, trié pour toi.
>
> **CE QUE FAIT L'APPLI**
>
> • Deux réglages et c'est parti : l'âge de ton enfant (0 à 5 ans) et ta
> ville, ou « Me localiser ». Aucun compte à créer pour voir les sorties.
> • Le top du jour : jusqu'à cinq sorties classées selon l'âge, la distance,
> le jour, la météo (l'intérieur passe devant quand il pleut) et la gratuité.
> Quand il n'y a que trois bonnes idées, tu en vois trois, pas cinq.
> • L'exceptionnel passe devant la routine : cirque de passage, festival,
> carnaval, marché de Noël.
> • Ton rayon : 10, 20, 30 ou 40 km.
> • Les jours suivants en un geste, pour préparer le week-end.
> • Garde une sortie pour plus tard, partage-la à l'autre parent ou aux
> copains.
> • « Pas pour nous » : écarte une sortie et dis pourquoi. Ça nous aide à
> régler le classement.
> • Un compte si tu veux, avec ton e-mail ou Google : tes sorties gardées te
> suivent sur tous tes appareils.
>
> **OÙ ÇA MARCHE**
>
> Née en Bretagne : Rennes, Bruz, Saint-Malo, Vitré, Saint-Brieuc, Vannes,
> Lorient, Brest, Quimper. Et aussi Nantes, Saint-Nazaire, Paris, Lille,
> Valenciennes, Dunkerque, Bordeaux, Libourne et Arcachon. Ta ville n'y est
> pas ? Demande-la depuis l'appli : ce sont vos demandes qui décident des
> prochaines.
>
> **D'OÙ VIENNENT LES SORTIES**
>
> Agendas publics (OpenAgenda, DATAtourisme, Que faire à Paris), tournées
> officielles des cirques, lieux vérifiés à la main et propositions
> d'organisateurs relues avant publication. Les horaires et les prix
> changent : la fiche te renvoie vers l'organisateur pour vérifier avant de
> partir.
>
> **TA VIE PRIVÉE**
>
> Pas de pub, pas de traceur publicitaire. Ta position n'est lue que si tu
> appuies sur « Me localiser », et elle est arrondie avant de quitter ton
> téléphone.
>
> Papa Parfait s'adresse aux parents. Une remarque, une sortie à nous
> signaler ? Écris-nous, on lit tout.

Longueur : environ 2 000 caractères, sous la limite de 4 000.

**Ce qu'on ne promet volontairement pas** (le code ne le fait pas encore) :

- l'alerte du week-end par e-mail (`ALERTE_ACTIVE = false` dans
  `src/config.js`) — à ajouter à la fiche le jour où elle est activée ;
- les piliers Couple, Moi, Tribu (en teaser, `PILIERS_ACTIFS` tout à
  `false`) ;
- le copilote (SOS crise, histoire du soir…) : absent de l'app Android ;
- des enfants de plus de 5 ans (`AGES_ENFANT` = 0 à 5).

**À ajouter seulement quand c'est vrai** : « Supprime ton compte depuis
l'appli » — le bouton est en cours d'ajout par un autre lot (écran Compte +
fonction SQL `supprimer_mon_compte`), il faut que la fonction soit appliquée
dans Supabase et testée sur le build avant de l'écrire.

---

## Catégorie et coordonnées

- **Type** : Application. **Catégorie** : Parentalité (Parenting).
  Repli possible : Style de vie. Recommandé : Parentalité, c'est là que
  cherche un papa, et la concurrence directe (Kidiklik, CitizenKid) s'y range
  aussi — à vérifier sur leurs fiches.
- **Tags** (choisis dans la liste Google, max 5) : à sélectionner dans la
  console ; viser « Sorties », « Famille », « Événements locaux » s'ils
  existent.
- **E-mail de contact** (obligatoire, public) : décision de Wassim — la
  politique de confidentialité cite aujourd'hui `loumiwassim@gmail.com`,
  `contact@papaparfait.fr` existe pour les organisateurs.
- **Site web** : le site WordPress de Papa Parfait.
- **Politique de confidentialité** :
  `https://papa-parfait-web.loumiwassim.workers.dev/confidentialite`
  (HTTP 200 vérifié le 15/11/2026).

## Mots-clés ASO

Google Play n'a pas de champ « mots-clés » : il lit le titre, la description
courte et la description longue. Les termes à garder présents dans ces textes
(déjà placés ci-dessus) :

- cœur : sortie enfant, sorties en famille, que faire avec les enfants,
  activité enfant, week-end en famille, sortie bébé / tout-petit ;
- intentions : aujourd'hui, ce week-end, quand il pleut, gratuit, près de
  chez moi ;
- villes : Rennes, Nantes, Paris, Lille, Bordeaux, Brest, Vannes ;
- différenciation : papa, top du jour, météo.

Volumes de recherche **non mesurés** : à vérifier (Semrush ou console Play,
onglet « Acquisition ») avant toute optimisation chiffrée. Ne pas bourrer la
description de mots-clés, Google le sanctionne.

---

## Visuels à produire

| Visuel | Exigence Google | État |
|---|---|---|
| Icône de la fiche | 512 × 512, PNG 32 bits, ≤ 1 Mo | **Proposée** : `icone-play-512.png` (ce dossier), charte Cockpit clair. À valider par Wassim. |
| Bannière (feature graphic) | 1024 × 500, PNG 24 bits ou JPEG, sans alpha | **Proposée** : `banniere-1024x500.png` (ce dossier). À valider. |
| Captures téléphone | 2 à 8 ; 320 à 3 840 px ; côté long ≤ 2 × côté court ; PNG 24 bits ou JPEG sans alpha. **Pour être éligible aux mises en avant : au moins 4 captures, 1080 px minimum, portrait 9:16 (1080 × 1920 au moins).** | À faire |
| Captures tablette 7" et 10" | Facultatives | Non prévues (app portrait téléphone) |
| Vidéo YouTube | Facultative | Non prévue |

### Liste des captures (1080 × 1920, portrait)

À faire sur le build Android de test interne (ou l'émulateur), avec une vraie
ville ouverte et une date qui rend un top plein — jamais de sortie inventée :

1. **Le top du jour** — accueil avec le bandeau météo et le panneau GO.
   Légende : « Ton top du jour, météo comprise ».
2. **La fiche d'une sortie** — photo, âge, prix, lien organisateur.
   Légende : « Tout pour décider en 10 secondes ».
3. **La mise en route** — âge de l'enfant + ville / « Me localiser ».
   Légende : « Deux réglages. Aucun compte à créer ».
4. **Le rayon et les autres jours** — sélecteur 10 / 20 / 30 / 40 km et
   onglets de dates. Légende : « Ton rayon, ton week-end ».
5. **Sorties gardées + partage** — liste « Tes sorties gardées ».
   Légende : « Garde-la, partage-la ».
6. **« Pas pour nous »** — la croix et les motifs.
   Légende : « Tu dis non, le top apprend ».

Habillage : fond sable `#ECE6DA`, légende en Saira Condensed encre, capture
dans un cadre encre 2 px, aucun autre accent que l'ambre déjà présent dans
l'app (charte §2). **Pas d'illustrations d'enfants ni de dessins enfantins** :
Google peut rejeter une app « 18 ans et plus » dont les visuels semblent viser
les enfants (voir `checklist-publication.md`, public cible).
