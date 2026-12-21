# ADR-076 — La caisse peut ajouter des extras à un article déjà envoyé en cuisine

Date : 2026-12-19

Statut : décision de Mamat du 2026-12-19, prise en conversation. Étend
l'ADR-074 à la caisse. Le reste de l'ADR-074 et de l'ADR-010 reste en vigueur.

## Contexte

- L'ADR-074 permet à la tablette serveur d'ajouter des extras à une ligne déjà
  envoyée en cuisine. À la caisse, une ligne envoyée reste verrouillée : seule
  la demande d'annulation est possible.
- Deux solutions ont été présentées à Mamat le 2026-12-19 : un bouton
  « + Extra » sur la ligne envoyée, avec la même mécanique que la tablette, ou
  des produits « Extra » vendus seuls, sans lien avec l'article.
- Mamat : « Le bouton + Extra ».

## Décision

1. **Même mécanique que la tablette.** À la caisse, une ligne envoyée en
   cuisine porte un bouton « + Extra ». Il ajoute des options d'un groupe à
   choix multiple à la ligne existante, sans PIN manager, comme l'ADR-074
   (ajout seulement, prix et stock recalculés par le serveur, trace
   `order.item_extras_added`, ticket « + EXTRA » à la station de la ligne).
2. **Périmètre caisse.** La commande est non payée (`pending_payment`), hors
   facture en compte, rattachée à la session de caisse ouverte de l'appelant :
   la même garde que l'ajout d'articles à une commande caisse. Cela couvre les
   commandes nées à la caisse et les commandes tablette reprises à la caisse.
   Mêmes refus de ligne que l'ADR-074 : annulée, offerte, remisée, combo.
3. **En ligne seulement.** Une commande locale hors ligne (numéro `L-`) n'a pas
   de lignes serveur : le bouton n'y est pas offert.

## Conséquences

- La RPC de la famille `add_order_item_extras` accepte une session de caisse
  en paramètre. Sans session, son comportement reste celui de la tablette.
- La trace d'audit distingue l'origine de l'ajout (`tablet` ou `pos`).
