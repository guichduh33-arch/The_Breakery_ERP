# ADR-064 — Le retrait d'une commande B2B déduit aussi la vitrine

Date : 2026-12-09

Statut : décision de Mamat du 2026-12-09, prise en conversation (« option A »).
**Remplace partiellement l'[ADR-036](036-stock-vitrine-independant-du-b2b.md)** :
seule la règle « les ventes BtoB ne modifient jamais le stock vitrine » change.
Les autres décisions de l'ADR-036 restent : le stock général doit suffire, le
réglage de stock négatif ne s'applique pas au BtoB, et un compteur vitrine nul
ou absent ne bloque jamais une commande BtoB.

## Contexte

Depuis l'[ADR-058](058-comptage-vitrine-cloture-et-reserve-delight.md), la production
enregistrée alimente le compteur vitrine, et le comptage du soir compare ce
compteur au reste compté.

Relevé du 2026-12-09, en lecture seule sur la production V3 : la commande B2B
`BO08122026081` a été retirée ce jour avec 20 Croissant et 15 Mini Croissant.
Le stock général a baissé de 20 et de 15. Le compteur vitrine n'a pas bougé.
Ces pièces venaient de la production du matin, entrée en vitrine. Le comptage
du soir les a donc prises pour des pièces manquantes.

## Décision

1. **Le retrait d'une commande B2B déduit le compteur vitrine** des produits de
   vitrine qu'il consomme, produits vendus ou ingrédients de recette, suivis
   en stock ou non, comme une vente du café.
2. Cette déduction ne bloque jamais le retrait : le compteur vitrine peut passer
   sous zéro, comme pour une vente du café depuis l'ADR-058. Seul le stock
   général reste un contrôle bloquant.
3. **L'annulation d'une commande B2B retirée rend à la vitrine ce que son retrait
   en a déduit**, jamais plus.
4. La création et la modification d'une commande B2B ne touchent pas la vitrine :
   le stock ne bouge qu'au retrait ([ADR-044](044-stock-b2b-au-retrait.md)).
5. La réserve Delight n'est jamais touchée par le B2B.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- La règle vit dans les deux helpers internes de stock de vente (familles
  `_record_sale_stock` et `_restore_sale_stock`), remplacés en place : aucun
  appelant ne change.
- La restitution relit, commande par commande, le solde des mouvements de
  vitrine de cette commande. Une commande retirée avant cette décision n'a
  aucun mouvement de vitrine : son annulation ne rend rien à la vitrine.
- Les ventes B2B rejouées par l'import historique gardent l'ancien
  comportement : elles ne touchent pas la vitrine.

## Historique

Les comptages déjà enregistrés ne sont pas recalculés. Les écarts de vitrine
causés par d'anciens retraits B2B se corrigent par le comptage du soir ou par
la revue du propriétaire.
