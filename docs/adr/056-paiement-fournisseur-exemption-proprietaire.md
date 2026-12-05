# ADR-056 — Paiement fournisseur : exemption du propriétaire

Date : 2026-12-05

Statut : décision de Mamat du 2026-12-05. Remplace la règle 8 d'ADR-055 ; les
autres règles d'ADR-055 restent en vigueur. La section « Choix de méthode »
porte des choix techniques de l'agent, pris dans le mandat : ils ne sont pas
des décisions de Mamat.

## Contexte

La règle 8 d'ADR-055 interdit à la personne qui a créé un bon de commande de
le payer. L'écran d'achat direct du back-office crée le bon et le paie en un
seul geste, par la même personne. Appliquée sans exception, la règle rend cet
écran inutilisable pour tous, propriétaire compris.

## Décision

La personne qui paie un fournisseur n'est pas celle qui a créé le bon de
commande, sauf le SUPER_ADMIN. L'exemption du SUPER_ADMIN est tracée, comme
l'auto-approbation d'une dépense. Pour les autres rôles, l'achat direct exige
deux personnes.

## Choix de méthode

- Le contrôle vit dans les RPC de paiement publiques (familles
  `record_po_payment` et `record_supplier_payment`), pas dans le helper interne
  commun : l'import d'historique, qui enregistre des paiements passés, n'est pas
  concerné.
- Un refus lève `payer_is_po_creator`. Un paiement exempté écrit l'action
  d'audit `po.payment.self_paid` avec `self_payment: true`.

## Conséquences

- Un MANAGER ou un ADMIN ne solde plus seul un achat qu'il a lui-même saisi.
- Le propriétaire garde l'achat direct en un geste ; chaque usage laisse une
  trace relisible.

## Bilan factuel

Aucune livraison à la date de la décision.

- Migration `20261205000008_antifraud_lot4_compta_b2b.sql`, appliquée sur la
  base dev le 2026-12-05, prouvée par
  `supabase/tests/antifraud_lot4_compta_b2b.test.sql` (refus du créateur MANAGER,
  paiement par un autre profil, exemption tracée du SUPER_ADMIN). Pas encore en
  production à cette date.
