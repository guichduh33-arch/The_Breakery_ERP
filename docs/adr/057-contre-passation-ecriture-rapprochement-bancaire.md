# ADR-057 — Contre-passation d'une écriture du rapprochement bancaire

Date : 2026-12-06

Statut : décision de Mamat du 2026-12-06. Précise ADR-052 pour les écritures
posées par le rapprochement bancaire ; les autres décisions d'ADR-052 restent
en vigueur. La section « Choix de méthode » porte des choix techniques de
l'agent, pris dans le mandat : ils ne sont pas des décisions de Mamat.

## Contexte

Relevé du 2026-12-06, en lecture seule sur la production. Le rapprochement
bancaire pose ses propres écritures : frais, intérêts, règlements carte ou
QRIS, frais sur un encaissement, arrondi (famille `bank_reconciliation_post`).
Chaque écriture réserve pour toujours ses lignes de relevé et ses lignes du
compte banque citées en source. Retirer l'association garde l'écriture et ses
réservations : c'est voulu, pour qu'un même encaissement ne finance pas deux
frais.

Le 2026-12-02, un frais de 99 900 IDR a été posté à tort sur une ligne de
relevé de 200 000 IDR (écriture `JE-20261027-0238`). L'association a été retirée
le 2026-12-04. L'écran montrait ensuite la ligne comme libre, mais toute
nouvelle écriture sur elle était refusée (`bank_line_unavailable_for_posting`).
Aucun geste ne permettait de compenser le frais et de rendre la ligne.

## Décision

1. **Une écriture posée par le rapprochement bancaire se contre-passe depuis
   le rapprochement.** La contre-passation compense l'écriture et rend ses
   lignes de relevé et ses lignes du compte banque, qui peuvent ensuite être
   rapprochées de nouveau.

## Choix de méthode

- **Règles d'ADR-052 reprises.** Contre-passation datée du jour en période
  ouverte, sous le droit de création des écritures manuelles, le PIN de
  l'auteur et un motif. Une écriture ne se contre-passe qu'une fois ; liens
  `reverses` et `reversed_by` dans les métadonnées des deux écritures.
- **Droits de l'écriture compensée.** Mêmes permissions que la famille
  `bank_reconciliation_post` : `accounting.bank.settle`,
  `accounting.bank.manage` et `accounting.je.create_manual`. Rapprochement en
  brouillon seulement ; refus si un rapprochement finalisé du même compte
  couvre le jour de la contre-passation (réserve d'ADR-048). Refus aussi si
  l'association active de l'écriture appartient à un rapprochement finalisé :
  un rapprochement finalisé ne change plus.
- **Une seule transaction.** Écriture inverse, retrait de l'association active
  éventuelle, libération des réservations (lignes de relevé, lignes de
  compensation, sources du compte banque), puis liaison de montant nul entre
  la ligne banque de l'écriture d'origine et celle de sa contre-passation. Les
  deux lignes s'annulent : cette liaison les explique sans ligne de relevé, et
  la finalisation n'a rien à reporter. La liaison ne se retire pas.
- **Versions.** Nouvelle famille `bank_reconciliation_reverse_entry` ; nouvelles
  versions des familles `bank_reconciliation_finalize` (une liaison sans ligne
  de relevé compte pour zéro) et `bank_reconciliation_unmatch` (refus de
  retirer la liaison d'une contre-passation). Les versions précédentes sont
  retirées dans la même migration.
- **Écran.** L'historique du relevé porte l'action « Reverse » sur chaque
  écriture non contre-passée. Une ligne de relevé tenue par une écriture non
  contre-passée est marquée et ne se sélectionne plus. La liaison d'une
  contre-passation n'offre pas de retrait.

## Conséquences

- Une erreur d'écriture bancaire laisse trois traces lisibles : l'écriture
  d'origine, sa contre-passation liée, puis la bonne écriture.
- Le mois de l'écriture d'origine garde son montant ; la correction porte sur
  le mois courant (ADR-052).
- La contre-passation générale des écritures manuelles (ADR-052) accepte encore
  une écriture du rapprochement, sans rendre ses lignes. Ce geste reste à
  fermer pour ces écritures.

## Bilan factuel

Relevé du 2026-12-06. Migration
`20261206000001_bank_reconciliation_reverse_entry.sql` appliquée en dev. Test
pgTAP `bank_reconciliation_reverse_entry.test.sql` exécuté sur dev : 30 sur 30.
Fusion par la PR #832 (`49b2ad0e`). En production le même jour, côté base et
back-office : migration appliquée en deux parties additives, back-office publié,
puis anciennes versions retirées. Détail et preuves :
[état des environnements](../runbooks/etat-environnements.md). La
contre-passation de `JE-20261027-0238` n'est pas faite à cette date.
