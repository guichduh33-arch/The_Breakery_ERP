# ADR-059 — Le Croffle retire un croissant de la vitrine

Date : 2026-12-07

Statut : décision de Mamat du 2026-12-07, prise en conversation. **Remplace
partiellement l'ADR-058, pour le Croffle seulement** : l'ADR-058 le rangeait
dans la réserve Delight (tableau des règles de fin de journée). Le reste de
l'ADR-058 ne change pas.

## Contexte

Relevé du 2026-12-07, en lecture seule sur la production V3.

- Le Croffle est fait à la demande avec un croissant. Sa recette est
  « Croissant ×1 ». Il est marqué produit de vitrine, sans suivi de stock.
- Avec les règles de l'ADR-058, un Croffle vendu seul passe par sa recette et
  retire un Croissant de la vitrine. Mais un Croffle choisi dans un Morning
  Delight est pris comme une pièce de vitrine : il retire un Croffle de la
  réserve Delight, et aucun Croissant.
- L'ADR-058 note un attendu de −44 pour le Croffle au comptage du 2026-12-06 :
  le Croffle n'est jamais mis en vitrine, il est fait avec un croissant.

## Décision

1. Le Croffle n'est pas un produit de vitrine. Il n'a ni vitrine propre, ni
   réserve Delight, ni ligne au comptage du soir.
2. Chaque Croffle vendu, seul ou dans un Morning Delight, retire un Croissant
   de la vitrine (le croissant du jour).
3. Les croissants retirés de la vitrine viennent des ventes de Croissant, de
   Croissant salés (catégorie Savoury Croissant) et de Croffle. La vente d'un
   Croissant Almond ne retire pas de Croissant de la vitrine : il a sa propre
   vitrine.

## Choix de méthode (agent)

- Aucune fonction ne change. La migration
  `20261207000020_adr059_croffle_from_croissant.sql` met le Croffle hors
  vitrine et son mode de comptage à `excluded`. Le Croffle est retrouvé par
  son nom ; il n'existe pas sur la base dev.
- Les points 2 et 3 reposent sur le catalogue : recettes « Croissant ×1 » et
  suivi de stock éteint sur le Croffle et les Croissant salés. Un changement
  de recette ou de suivi de stock dans le back-office change ce résultat.
- Preuve : `supabase/tests/adr059_croffle_from_croissant.test.sql`.
