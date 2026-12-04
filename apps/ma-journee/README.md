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

## API Qonto (relevé du 2026-12-04, doc officielle docs.qonto.com)

- Base : `https://thirdparty.qonto.com`. En-tête
  `Authorization: <identifiant>:<clé secrète>` (pas de Basic, pas de Base64).
  Clé générée dans l'app Qonto : Intégrations et partenariats → Clé API.
  Elle donne accès surtout à des lectures.
- `GET /v2/organization` → `organization.bank_accounts[]` (`id`, `name`,
  `status` « active »/« closed », `main`, `is_external_account`).
- `GET /v2/transactions` : `bank_account_id` obligatoire, `side=credit`,
  `status[]=completed`, `settled_at_from` + `settled_at_to` (ISO, toujours par
  paire), `page`, `per_page` ≤ 100. Pagination : `meta.next_page` (null à la
  fin). Champs lus : `amount_cents`, `settled_at`, `label` (nom de la
  contrepartie), `clean_counterparty_name` (peut être null).
- `GET /v2/client_invoices` : `filter[status]=unpaid`, `page`,
  `per_page` ≤ 500. Champs lus : `number`, `issue_date`, `due_date`,
  `total_amount_cents`, `invoice_url` (page publique pay.qonto.com, 180 jours),
  `client.name` (sociétés) ou `client.first_name` + `client.last_name`
  (particuliers, indépendants).
- Limites : 1 000 requêtes / 10 s, 10 000 / 10 min, par adresse IP.
- Aucun lien documenté vers une transaction dans l'app : un virement ouvre
  `https://app.qonto.com`.

### Règles du bloc Argent

- Comptes lus : `status` = active et pas `is_external_account`.
- Encaissé du mois = somme des crédits réglés dont le jour parisien de
  `settled_at` est dans le mois civil en cours. Libellé : « Encaissé ce mois
  (crédits Qonto) ». **À contrôler à l'essai réel** : si des virements entre tes
  propres comptes arrivent en crédit, ils sont comptés ; la doc ne permet pas de
  les distinguer avec certitude.
- Factures `unpaid` rapprochées des crédits : même montant en centimes,
  contrepartie (`label` ou `clean_counterparty_name`) contenant tous les mots
  du nom du client, dans n'importe quel ordre (sans accents ni casse), crédit
  réglé le jour d'émission ou après.
  Factures traitées de la plus ancienne à la plus récente ; un crédit ne sert
  qu'une fois. Rapprochée → « Payée (virement du JJ/MM) ». Sinon impayée :
  rouge au-delà de 30 j de retard sur `due_date`, orange de 1 à 30 j, sans
  alerte si pas encore échue.
- Crédits lus depuis la plus ancienne date parmi : émission de la plus vieille
  facture impayée, 1er du mois, J−7.
