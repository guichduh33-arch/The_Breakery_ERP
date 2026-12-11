# ADR-068 — Le comptage du soir ne déclare plus de perte automatique, sauf la réserve Delight

Date : 2026-12-11

Statut : décision de Mamat du 2026-12-11, prise en conversation (« option A »).
**Remplace partiellement l'[ADR-058](058-comptage-vitrine-cloture-et-reserve-delight.md)**,
décision 5, pour deux lignes du tableau seulement :

- « Jeté le 1er soir » : le reste n'est plus déclaré en perte par le comptage ;
- « Durée maximale » : une pièce qui dépasse sa durée n'est plus déclarée en
  perte par le comptage.

Les lignes « Congelé » et « Réserve Delight », la décision 6 (une pièce de la
réserve non vendue le lendemain est perdue) et les autres décisions de
l'ADR-058 restent.

## Contexte

Relevé du 2026-12-10 et du 2026-12-11, en lecture seule sur la production V3 :

- Le comptage du soir déclarait seul des pertes pour trois cas : le reste d'un
  produit « jeté le soir » (Pizza Slice, Sausage Roll), une pièce d'un produit
  à durée maximale qui la dépasse (12 produits à 78 h : quiches, paninis,
  croque-monsieur et pâtisseries), et la réserve Delight non vendue.
- Le 10 décembre, plusieurs pertes automatiques se doublaient d'une perte
  saisie à la main par l'équipe pour les mêmes pièces.
- Mamat : « ne t'occupe pas d'automatiquement classer en waste les quiches et
  autres savouries, mais juste les viennoiseries des Morning Delight ». Entre
  deux options présentées, Mamat a choisi l'option A : la perte automatique ne
  reste que pour la réserve Delight, y compris pour les pâtisseries à 78 h, la
  Pizza Slice et le Sausage Roll.

## Décision

1. **Le comptage du soir ne déclare plus de perte pour un produit « jeté le
   soir » ni pour un produit à durée maximale.** Leur reste compté reste en
   vitrine.
2. **L'équipe déclare elle-même ce qu'elle jette**, par une perte de vitrine
   avec un motif, comme toute autre perte (ADR-041).
3. **La réserve Delight non vendue le lendemain reste déclarée en perte par le
   comptage.** C'est la seule perte que le comptage déclare encore.

Conséquence acceptée : une pièce jetée sans déclaration reste au compteur de
vitrine. Le comptage du soir suivant la montre en écart.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- Nouvelle version des deux RPC du comptage : familles
  `submit_display_day_closing` et `correct_display_day_count`, v4. Les v3
  deviennent des relais vers les v4, comme la v2 de la correction l'était déjà :
  une caisse ou un back-office non mis à jour suit la nouvelle règle.
- La requête enregistrée du comptage porte la version 4. Une correction d'un
  jour compté en v4 traite un produit « jeté le soir » comme « gardé », car son
  reste est resté en vitrine. Un jour compté avant garde la correction v3.
- L'âge maximal reste un réglage du produit. Il n'a plus d'effet au comptage ;
  le back-office le dit.
- Un rejeu d'un comptage envoyé en v3 avant le déploiement, avec la même clé,
  est refusé (`idempotency_conflict`) : la requête enregistrée n'a plus la même
  version. Ce cas se limite aux minutes du déploiement.

## Historique

Les comptages et les déclarations déjà enregistrés ne sont pas recalculés. Les
déclarations en attente se règlent dans la revue des déclarations.

## Réversibilité

Gestes de retour, dans une nouvelle migration :

1. remettre les corps v3 d'avant cette décision, ceux de
   `20261207000014_adr058_submit_display_day_closing_v3.sql` et
   `20261207000016_adr058_correct_display_day_count_v3.sql` ;
2. supprimer les v4, après avoir remis les appels de la caisse et du
   back-office sur les v3.

Les jours comptés entre-temps ne reçoivent pas de perte rétroactive.
