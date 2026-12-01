# ADR-052 — Contre-passation des écritures manuelles et clôture motivée

Date : 2026-12-01

Statut : décisions de Mamat du 2026-12-01 (évolutions F9-01 et F9-04 de
l'audit Finance du 2026-11-30). La section « Choix de méthode » porte des choix
techniques de l'agent, pris dans le mandat : ils ne sont pas des décisions de
Mamat.

## Contexte

L'audit Finance du back-office du 2026-11-30 a comparé le domaine aux
pratiques de Zoho Books. Ses lots de correction F1 à F8 sont publiés en
production le 2026-12-01. Le lot F9 propose dix capacités nouvelles ; Mamat a
décidé le 2026-11-30 qu'aucune ne serait codée sans ADR, puis a retenu le
2026-12-01 les deux premières candidates. Les huit autres restent des
propositions, sans décision.

État relevé le 2026-12-01, sur les corps live de la base de développement et en
lecture seule sur la production :

- Une écriture manuelle se crée par la famille `create_manual_je`, avec la
  permission `accounting.je.create_manual`, le PIN de l'auteur et une date en
  période ouverte. Aucun geste ne la corrige ensuite. Le principe comptable du
  projet est « rien ne se corrige, tout se compense », mais rien ne permet de
  compenser une écriture manuelle autrement qu'en la ressaisissant à l'envers,
  sans lien avec l'originale.
- Le type « manuel » ne couvre pas que le formulaire. En production, 148
  écritures le portent : 123 saisies au formulaire, 25 posées par des imports
  et des reclassements (`bank_books_import_2026`, `boss_withdrawal_safe_reclass`,
  `stock_chain_catchup`).
- Un mécanisme interne de contre-passation existe déjà pour la clôture de
  caisse (famille `_reverse_shift_journal_entry`) : écriture inverse datée du
  jour, lien dans les deux sens, refus d'une seconde contre-passation.
- Une période se clôt (famille `close_fiscal_period`) ou se verrouille sous la
  permission `accounting.period.close` et le PIN, sans motif. La base garde
  l'auteur et la date de la clôture et du verrouillage ; l'écran des périodes
  montre les dates, pas les auteurs.
- Une période close se rouvre (famille `reopen_fiscal_period`) par le seul
  propriétaire, sous PIN, avec un motif facultatif. Une période verrouillée ne
  se rouvre jamais, ni une période dont l'exercice est clôturé.

## Décision

### Contre-passation (F9-01)

1. **Seules les écritures de type manuel se contre-passent par ce geste.** Une
   écriture posée par un flux métier (vente, dépense, achat, caisse, stock,
   production) se corrige par le geste de ce flux, jamais par ce bouton.
2. **La contre-passation est datée du jour et exige une période ouverte.** Un
   mois déjà clos ou déclaré ne change pas.
3. **Elle demande le même droit que la création d'une écriture manuelle, le PIN
   de l'auteur et un motif obligatoire.** Une écriture ne se contre-passe
   qu'une fois, et une écriture de contre-passation ne se contre-passe pas.

### Clôture motivée (F9-04)

4. **Un motif est obligatoire pour verrouiller une période et pour la
   rouvrir.** La clôture simple du mois reste sans motif.
5. **L'écran des périodes montre qui a clôturé ou verrouillé chaque période, et
   quand.** Les limites de la réouverture ne changent pas : propriétaire seul,
   jamais après un verrouillage ni après la clôture de l'exercice.

## Choix de méthode

- **Périmètre du type manuel.** La décision 1 vise le type tel que la base le
  porte : les 25 écritures d'import et de reclassement y entrent, comme les
  écritures saisies au formulaire. Une écriture d'import erronée se corrige
  ainsi, avec une trace, sans réimport.
- **Une RPC dédiée, nouvelle famille.** Elle suit le patron de la
  contre-passation de caisse : lignes inversées, totaux échangés, lien dans les
  métadonnées de l'écriture (`reverses` sur la nouvelle, `reversed_by` sur
  l'originale), sans colonne nouvelle, verrou de ligne sur l'originale. Le
  motif va dans la description de la nouvelle écriture et dans `audit_logs`
  (`actor_id` = profil, jamais `auth.uid()`). Idempotence métier par clé
  fournie par le client. Droits : aucun accès `PUBLIC` ni `anon` (révocation
  des privilèges par défaut comprise), exécution réservée à `authenticated`
  avec contrôle de la permission dans le corps.
- **Une écriture rapprochée avec la banque reste contre-passable**, avec la
  même réserve que pour un paiement fournisseur (ADR-048) : la
  contre-passation est refusée si elle ajoute une ligne bancaire dans un mois
  dont le rapprochement est finalisé. Sinon, l'originale garde son
  rapprochement ; la nouvelle écriture arrive non rapprochée et se rapproche à
  son tour.
- **Le motif de verrouillage** demande une colonne sur les périodes et une
  nouvelle version de la famille `close_fiscal_period` ; le motif de
  réouverture devient obligatoire par une nouvelle version de la famille
  `reopen_fiscal_period`. Le séquencement des versions et du back-office suit
  la règle de versionnement d'`AGENTS.md` ; la publication en production
  ne laisse jamais le back-office appeler une version retirée.
- **Interface.** Le tiroir d'une écriture manuelle porte l'action « Reverse
  entry » avec le panneau de conséquence commun (comptes, montants, date,
  irréversibilité) ; l'originale et sa contre-passation se lient l'une à
  l'autre. L'écran des périodes, qui montre déjà les dates, ajoute l'auteur de
  la clôture ou du verrouillage, et le motif de verrouillage.

## Conséquences

- Une erreur dans une écriture manuelle laisse trois traces lisibles :
  l'originale, sa contre-passation liée, puis l'écriture juste.
- Les soldes du mois courant bougent à la contre-passation ; ceux du mois de
  l'originale, s'il est encore ouvert, ne bougent pas. Le grand livre montre
  l'écart entre les deux dates.
- Un appelant qui verrouille ou rouvre sans motif est refusé après la bascule.

## Bilan factuel

Relevé du 2026-12-01 : décision prise, rien n'est développé.

Relevé du 2026-12-01, sur la base de développement seulement. Migrations
`20261201000001_reverse_manual_je.sql` et `20261201000002_fiscal_period_reasons.sql`
appliquées en dev. Tests pgTAP exécutés sur dev : `reverse_manual_je.test.sql`
28 sur 28, `fiscal_period_lock_reason.test.sql` 11 sur 11,
`reopen_fiscal_period.test.sql` 20 sur 20. Suite back-office : 3 119 tests
passés. Aucun parcours fait dans un navigateur. Rien n'est publié en
production à cette date.

Relevé du 2026-12-01, de 17 h 00 à 18 h 35 (UTC+8), en production. Code
fusionné par la PR #810 (`7da06b2d`). Partie additive appliquée : les trois
nouvelles fonctions ont le même `md5` et les mêmes droits qu'en dev. Back-office
`7da06b2d` publié ; le bundle servi appelle les nouvelles versions et plus les
anciennes. `close_fiscal_period_v2` et `reopen_fiscal_period_v1` retirées
ensuite. Aucune contre-passation, aucun verrouillage et aucune réouverture faits
en production. Preuves datées : `docs/runbooks/etat-environnements.md`.
