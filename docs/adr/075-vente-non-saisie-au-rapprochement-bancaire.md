# ADR-075 — Rapprocher un versement supérieur aux ventes en déclarant la vente non saisie

Date : 2026-12-16

Statut : décision de Mamat du 2026-12-16, prise en conversation (« Modifier
l'ERP »). Les choix de méthode ci-dessous (comptes, TVA, colonne, version de la
RPC) sont ceux de l'agent ; ils sont à confirmer par Mamat avant la fusion.

## Contexte

- Mamat : « le settlement du 13 est superieur au vente qris du 12 car une
  transaction de 30k n'a pas pu etre enregistrer comment resoudre ce
  probleme? »
- Relevé Mandiri du 13 déc. 2026 : versement QRIS de 2 965 368 IDR pour des
  ventes QRIS enregistrées le 12 de 2 952 000 IDR. Avec la vente non saisie de
  30 000, la commission est de 16 632 (0,56 %).
- `bank_reconciliation_post_v8` exige `banque = compensation − commission` avec
  une commission positive ou nulle. Un versement supérieur aux ventes
  enregistrées ne peut donc pas être rapproché.

## Décision

1. **Mamat** : quand le versement dépasse les ventes sélectionnées parce
   qu'une vente n'a pas été saisie en caisse, l'opérateur déclare le montant de
   cette vente au moment du rapprochement.
2. **Agent — RPC.** `bank_reconciliation_post_v9` reprend la v8 et ajoute
   `p_unrecorded_sale` (défaut 0). La v8 est supprimée dans la même migration.
   Le contrôle devient `banque = compensation + vente non saisie − commission`.
3. **Agent — écriture.** La vente non saisie est créditée en 4100 (ventes
   comptoir) et 2110 (PB1 à payer), PB1 inclus au taux courant
   (`current_pb1_rate()`), arrondi à 100 IDR comme les ventes. Elle entre dans
   la même écriture que le versement.
4. **Agent — périmètre.** Seulement pour un rapprochement de type
   `settlement` ; montant strictement positif et au plus égal au montant
   bancaire. Aucune commande et aucun mouvement de stock ne sont créés.
5. **Agent — trace.** Le montant est gardé dans
   `bank_reconciliation_entries.unrecorded_sale_amount` et figure dans la
   charge utile signée de la tentative.

## Conséquences

- Le chiffre d'affaires et la PB1 du jour du versement incluent la vente non
  saisie ; les rapports de caisse et de stock ne la voient pas.
- L'annulation par `reverse_entry_v1` contrepasse aussi les lignes 4100/2110.
- L'écran de validation affiche le montant et ses comptes avant le PIN
  manager.
