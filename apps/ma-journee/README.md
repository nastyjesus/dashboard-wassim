# Ma journée

Appli de bureau Windows (Electron) de pilotage quotidien : agenda, mails,
argent, relances. Lecture seule.

- Spec : `docs/superpowers/specs/2026-12-04-ma-journee-design.md`
- Plan : `docs/superpowers/plans/2026-12-04-ma-journee-plan.md`

## Bases Notion (relevé du 2026-12-04, tâche 0)

Lu dans Notion via le connecteur. Si un schéma change, mettre cette section à
jour avant de toucher `src/sources/relances.js`.

### « 🎯 Pilotage 26/27 »

- Base : `4a170125-7479-407f-9d8f-115c43540d78`
- Champs utilisés : `Client` (titre), `Statut` (select), `Étape` (select),
  `Début` (date), `Durée mois` (nombre), `Relance` (date), `RDV prévu` (date).
- Valeurs de `Statut` : Signé, Pipeline, Terminé, Config, Membre BNI,
  Prospect BNI, Activité BNI.
- Valeurs de `Étape` : Prospect, Contacté, Diagnostic, Propale, Signé, Perdu.
- **Lignes ignorées** (décision de Wassim du 2026-12-04) :
  - `Statut` ∈ { Terminé, Config, Membre BNI, Prospect BNI, Activité BNI } ;
  - `Étape` = Perdu.

### « 💰 Suivi contrats »

- Base : `17e24372-0b92-4959-9dbe-37793a7b9b45`
- **Pas de champ statut.** Champs utilisés :
  - `Clients` (titre) ;
  - `Type` (select) : on garde seulement `Commission BNI` ;
  - `Date` (date) ;
  - `Tarif prestation` (nombre, euros) ;
  - ` Facture envoyée` (case à cocher) ;
  - ` Paiement OK` (select, une seule valeur : « Paiement OK »).
- ⚠ ` Facture envoyée`, ` Paiement OK`, ` Acompte` et ` Traitement OK=Livrée`
  ont **une espace au début de leur nom**. Les écrire exactement ainsi dans le
  code.
- **Règle d'affichage des commissions BNI** (décision du 2026-12-04) :
  - ` Facture envoyée` décochée → « à facturer » ;
  - facture envoyée et ` Paiement OK` vide → « en attente de paiement » ;
  - ` Paiement OK` renseigné → close, non affichée.
- Libellé de la ligne : « BNI — commission <Clients> » (jamais
  « renouvellement »).

### Jeton Notion

L'intégration dont le jeton est saisi dans Réglages doit être connectée aux
deux bases (menu ••• de la base → Connexions).
