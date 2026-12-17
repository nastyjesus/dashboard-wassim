# Checklist de publication Android — Papa Parfait

État au 15 novembre 2026. Légende : ✅ fait et vérifié · 🟡 préparé, à
finir · ⬜ à faire · 👤 exige Wassim (décision, compte, paiement ou clic
dans une console).

Règles Google vérifiées le 15/11/2026 sur l'aide Play Console (liens en fin
de document). Rien n'est déployé ni soumis par ce document : chaque build et
chaque envoi est lancé par Wassim.

---

## 0. Préalables

| | Étape | Détail |
|---|---|---|
| ✅ | Compte développeur Google Play | Créé et vérifié (`decisions.md`). |
| 👤 | **Type de compte : personnel ou organisation ?** | Si **personnel créé après le 13 novembre 2023** : test **fermé** obligatoire avec **au moins 12 testeurs inscrits sans interruption pendant 14 jours** avant de pouvoir demander l'accès à la production (aide Google 14151465). Le test interne ne compte pas. À vérifier dans la console (Paramètres > Compte développeur). |
| ✅ | Identifiant d'app | `com.papaparfait.app` (définitif dès le premier envoi). |
| ✅ | Politique de confidentialité en ligne | `https://papa-parfait-web.loumiwassim.workers.dev/confidentialite` → HTTP 200 le 15/11/2026. 🟡 Contenu en cours de reprise par un autre lot (position, suppression). |
| 👤 | Compte Expo / EAS | `eas login`, puis `eas init` si le projet n'a pas encore d'`extra.eas.projectId` (absent de `app.json` aujourd'hui : `eas build` le demandera et l'écrira). |

## 1. Configuration du build (lot A)

| | Étape | Détail |
|---|---|---|
| ✅ | `eas.json` | Profil `production` : `.aab` (`app-bundle`), `autoIncrement`, `environment: production`. Profil `preview` : `.apk` interne, `environment: preview`. Soumission : piste `internal`, `releaseStatus: draft`. |
| ✅ | Numéro de version | `version` 1.0.0 ; `versionCode` géré par EAS (`appVersionSource: remote` + `autoIncrement`) — ne pas l'écrire dans `app.json`. |
| ✅ | `scheme: papaparfait` | Ajouté. Sans lui, `Linking.createURL` **lève une erreur** en build de production (« Cannot make a deep link into a standalone app with no custom scheme defined », `expo-linking/build/Schemes.js`) → la connexion Google planterait. |
| 👤 | URL de retour Supabase | Ajouter `papaparfait://**` dans Supabase > Authentication > URL Configuration > Redirect URLs (documenté par le lot Comptes). |
| ✅ | Permissions Android | Manifeste résolu (`expo config --type introspect`) : `INTERNET`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`. Bloquées : `SYSTEM_ALERT_WINDOW`, `VIBRATE`, `READ/WRITE_EXTERNAL_STORAGE` (inutilisées). Pas de position en arrière-plan. Les manifestes des bibliothèques natives fusionnés au build ne sont pas visibles dans l'introspection : relire la liste dans la console après le premier envoi (Version > Explorateur d'app bundle). |
| ✅ | Icônes et splash à la charte | Les anciennes icônes étaient **terracotta `#D95B43`** (charte abandonnée). Remplacées par sable `#ECE6DA` + « PP » encre Saira Condensed + voyant ambre. Fond adaptive `#ECE6DA`, splash fond sable. 👤 À valider visuellement. |
| 🟡 | Variables Supabase dans le build | `.env.local` est ignoré par git, donc **absent du build EAS** : sans action, l'app Android tournerait en mode local sans comptes. 👤 Créer les deux variables dans l'environnement `production` (et `preview`) : `eas env:set --name EXPO_PUBLIC_SUPABASE_URL --value … --environment production --visibility plaintext`, idem `EXPO_PUBLIC_SUPABASE_ANON_KEY` (clé publique par nature, visibilité `plaintext` ou `sensitive`). |
| 🟡 | `expo-doctor` | 19/21. Échecs : versions de correctif en retard (expo 57.0.15 → ~57.0.33, expo-linking, expo-location, expo-splash-screen, react-native 0.86.2 → 0.86.3) et `expo-constants` en double. Correctif : `npx expo install --fix` dans `apps/on-sort`, **une fois les autres lots terminés** (réécrit `node_modules` et `package-lock.json`), puis relancer `npx expo-doctor`. |
| ⬜ | `expo-system-ui` | `userInterfaceStyle: light` « requiert expo-system-ui » sur Android selon la doc v57. Non installé ; doctor ne le signale pas. À ajouter avec `npx expo install expo-system-ui` en même temps que le point précédent. |

## 2. Premier build et test interne

| | Étape | Détail |
|---|---|---|
| 👤 | Appliquer `supprimer_mon_compte` dans Supabase | Fonction livrée dans `supabase/schema.sql`, pas encore exécutée. Sans elle le bouton « Supprimer mon compte » échoue. |
| 👤 | Build | `cd apps/on-sort && eas build --platform android --profile production`. Le premier build propose de générer la clé de signature : accepter (EAS la garde). |
| 👤 | Créer l'app dans la Play Console | Nom « Papa Parfait », langue par défaut français, Application, Gratuite. **Gratuite est définitif** ; les achats intégrés (Lot 5) restent possibles dans une app gratuite. |
| 👤 | Clé de compte de service Google | Pour `eas submit` : créer la clé (guide expo.fyi/creating-google-service-account), l'importer dans expo.dev > Credentials > Android. Sinon : premier envoi à la main du `.aab` dans la console (les deux sont possibles selon la doc EAS). |
| 👤 | Envoi | `eas submit --platform android --profile production` → piste test interne, en brouillon. Finir la release dans la console. |
| 👤 | Testeurs internes | Liste d'e-mails (jusqu'à 100), lien d'inscription à partager. Pas de revue Google longue sur cette piste. |
| ⬜ | Recette sur téléphone | Mise en route, « Me localiser » (accepter **et** refuser), top, rayon, autres jours, garder, partager, « Pas pour nous », compte e-mail, **compte Google** (retour `papaparfait://`), suppression de compte, icône thématique Android 13+, splash. |

## 3. Contenu de l'app (Play Console > Règles > Contenu de l'app)

Tout est obligatoire avant la production, et la plupart avant le test fermé.

| | Section | Réponse proposée |
|---|---|---|
| 🟡 | Politique de confidentialité | URL ci-dessus. |
| 👤 | Accès à l'app | Tout est accessible sans identifiants (le compte est facultatif et libre). Recommandé quand même : fournir un compte de test e-mail + mot de passe pour que l'examinateur voie l'écran Compte et la suppression. |
| ✅ | Annonces | **Non**, l'app ne contient pas de publicité. |
| 👤 | Classification du contenu (questionnaire IARC) | Catégorie « Référence, actualités ou éducation » ou « Tous les autres types » à choisir ; pas de violence, sexe, langage, drogues, jeux d'argent ; **pas d'interaction entre utilisateurs** tant que la Tribu est éteinte ; **partage de position : oui** (vers notre serveur, pas vers d'autres utilisateurs — répondre selon la formulation exacte de la question) ; pas d'achats numériques pour l'instant. Note attendue : tout public. À refaire quand la Tribu ou les achats arrivent. |
| 👤 | **Public cible** | Voir décision D1 ci-dessous. Recommandé : **18 ans et plus uniquement**. |
| 🟡 | Sécurité des données | `data-safety.md` (ce dossier). |
| ⬜ | Suppression de compte — **URL web** | Exigée par Google (aide 13327111) : une page web fonctionnelle, qui nomme l'app ou le développeur tel qu'affiché sur Play, où l'on peut demander la suppression **sans réinstaller l'app**, et qui dit quelles données sont supprimées ou conservées. **N'existe pas encore** : décision D2. |
| ✅ | Application d'actualités, gouvernementale, fonctions financières, santé, VPN | Non à tout. |
| ⬜ | Autorisations sensibles | Pas de position en arrière-plan → pas de déclaration spéciale attendue. À confirmer après le premier envoi (la console signale d'elle-même ce qui manque). |

## 4. Fiche Play Store

| | Élément | État |
|---|---|---|
| 🟡 | Titre, descriptions | `fiche-store.md`. |
| 🟡 | Icône 512 | `icone-play-512.png` — à valider. |
| 🟡 | Bannière 1024 × 500 | `banniere-1024x500.png` — à valider. |
| ⬜ | Captures | 4 à 6 en 1080 × 1920, liste dans `fiche-store.md`, à faire sur le build de test. |
| 👤 | Catégorie, e-mail de contact, site | Parentalité recommandée ; e-mail : décision D4. |
| ⬜ | Pays de distribution | France (zones ouvertes toutes françaises). Belgique / Suisse : inutile tant qu'aucune ville n'y est ouverte. |

## 5. Test fermé (si compte personnel récent) puis production

| | Étape | Détail |
|---|---|---|
| 👤 | Test fermé | Créer une piste fermée, y promouvoir le build, inviter **12 testeurs minimum** (réseau breton de Wassim, BNI…), qu'ils **restent inscrits 14 jours d'affilée**. Prévoir 15-20 personnes pour tenir les 12. |
| 👤 | Demande d'accès production | Bouton dans le tableau de bord, questionnaire sur le test (retours reçus, corrections). |
| 👤 | Mise à jour de `LIEN_APP` | `src/config.js` partage encore l'URL de la PWA ; la remplacer par le lien Play une fois l'app publique (lot code). |
| 👤 | Production | Déploiement progressif conseillé (20 % puis 100 %). Revue Google : plusieurs jours possibles pour une première app. |

---

## Décisions à prendre par Wassim

**D1 — Public cible.** L'app parle d'enfants (0-5 ans) mais s'adresse aux
parents.
- *18+ uniquement* (recommandé) : hors politique Familles, pas d'exigences
  supplémentaires sur les SDK ni sur le contenu. Risque : Google peut rejeter
  si la fiche « semble viser les enfants » (dessins enfantins, personnages
  jeunes) → visuels sobres, cockpit, pas d'illustration d'enfant. Option
  « Restreindre l'accès aux mineurs » disponible, à ne pas cocher (inutile et
  réduit la portée).
- *Inclure des tranches de moins de 13 ans* : politique Familles complète,
  contraintes fortes (SDK certifiés, contenu, revue plus stricte) pour aucun
  gain — les enfants n'utilisent pas l'app. Déconseillé.

**D2 — URL web de suppression de compte.**
- *Section ancrée dans `/confidentialite`* (ex. `…/confidentialite#supprimer`) :
  gratuit, déjà en ligne, la section existe (demande par e-mail). Il suffit
  que le titre soit visible et que l'ancre soit stable. Recommandé pour aller
  vite.
- *Page dédiée `/supprimer-mon-compte`* (worker PWA ou site WordPress) : plus
  claire pour Google et l'utilisateur, possible formulaire ; demande du
  travail (lot worker/site) et une page de plus à maintenir.

**D3 — Position « précise » au sens Google.** Déclarer « précise » (rien à
coder, recommandé) ou passer l'arrondi à 0,02° + bloquer
`ACCESS_FINE_LOCATION` pour ne déclarer qu'« approximative » (code + test sur
téléphone ; top un peu moins fin en bordure de rayon). Détail dans
`data-safety.md`.

**D4 — E-mail public de la fiche.** `contact@papaparfait.fr` (recommandé :
pro, déjà utilisé pour les organisateurs, n'expose pas l'adresse perso) ou
`loumiwassim@gmail.com` (celle de la politique aujourd'hui — à aligner dans
les deux cas).

**D5 — Nouvelles icônes.** Valider la proposition « PP + voyant ambre » sur
sable, ou fournir un logo. Les fichiers `pwa-*.png`, `apple-touch-icon.png`
et `favicon.png` ont aussi été refaits : ils partiront en production avec le
prochain push (PWA). Les anciens (terracotta) sont dans l'historique git.

**D6 — Open-Meteo.** Considéré comme prestataire (pas un « partage »).
Rappel roadmap Lot 6 : usage non commercial aujourd'hui, à régulariser
**avant** la première vente, pas avant la publication gratuite.

---

## Sources consultées le 15/11/2026

- Test fermé comptes personnels : support.google.com/googleplay/android-developer/answer/14151465
- Suppression de compte : support.google.com/googleplay/android-developer/answer/13327111
- Sécurité des données : support.google.com/googleplay/android-developer/answer/10787469
- Public cible et contenu : support.google.com/googleplay/android-developer/answer/9867159
- Éléments graphiques de la fiche : support.google.com/googleplay/android-developer/answer/9866151
- Expo v57 : config app (`scheme`, `adaptiveIcon`, `blockedPermissions`), `expo-splash-screen`, `expo-location`, variables d'environnement EAS, `eas.json`, EAS Submit Android (docs.expo.dev)
