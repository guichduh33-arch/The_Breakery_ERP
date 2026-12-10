# ADR-067 — Une production saisie après le comptage de vitrine ne va pas en vitrine

Date : 2026-12-10

Statut : décision de Mamat du 2026-12-10, prise en conversation (« option 1 »).
**Remplace partiellement l'[ADR-058](058-comptage-vitrine-cloture-et-reserve-delight.md)**,
décision 3, seulement pour la phrase « la production enregistrée alimente la
vitrine » : elle ne vaut plus pour une production saisie sur un jour déjà
compté. Les autres décisions de l'ADR-058 restent.

## Contexte

Relevé du 2026-12-10, en lecture seule sur la production V3, pour le Cruffin :

- Le 9 décembre, la production du matin a été oubliée. Le comptage du soir
  (18 h 14) a trouvé 1 pièce pour un compteur vitrine à −4 : il a corrigé la
  vitrine de +5.
- À 18 h 51, la production oubliée (5 pièces) a été saisie. Elle a versé +5 en
  vitrine une seconde fois.
- Le 10 au soir, le compteur attendait 8 pièces pour 4 réelles. Le comptage a
  produit une déclaration de perte de 4 pièces qui n'étaient pas perdues ; elles
  étaient dans la réserve Delight du lendemain.

Le comptage du soir mesure la vitrine réelle. Une production saisie ensuite pour
le même jour ne peut pas savoir si ses pièces étaient déjà comptées.

## Décision

1. **Une production saisie alors que le jour a déjà un comptage de vitrine ne va
   pas en vitrine.** Le jour retenu est le jour de saisie, ou le jour de
   production déclaré s'il est déjà compté.
2. Elle garde tout son effet sur le stock général et sur ses consommations.
3. Le comptage suivant règle la vitrine.

Conséquence acceptée par Mamat : une vraie cuisson du soir, faite pour le
lendemain et saisie après le comptage, n'entre pas en vitrine. Le comptage du
lendemain soir en montre l'écart.

Cas inchangé : une production versée en vitrine avant le comptage, puis annulée
après, retire toujours de la vitrine ce qu'elle y avait versé. Le comptage
suivant règle l'écart éventuel.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- La règle vit dans le helper interne qui verse la production en vitrine
  (`stock_private`, famille `feed_display_from_production`), remplacé en place :
  aucun appelant ne change.
- Une production non versée laisse une trace d'audit
  `display.production_feed_skipped`, qui nomme le comptage et la quantité.
- Son annulation ne retire rien de la vitrine, puisqu'elle n'y a rien versé.

## Historique

Les comptages et les déclarations déjà enregistrés ne sont pas recalculés. Les
déclarations en attente du 10 décembre se règlent dans la revue des
déclarations.

## Réversibilité

Geste de retour : une nouvelle migration qui remplace le helper par son corps
d'avant cette décision, celui de
`20261207000007_adr058_production_feeds_display.sql`. Les productions saisies
entre-temps ne sont pas reversées en vitrine.
