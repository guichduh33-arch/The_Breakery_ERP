# ADR-077 — Le super admin saisit une commande au back-office, hors caisse

Date : 2026-12-22

Statut : décision de Mamat du 2026-12-22, prise en conversation. Les choix de
méthode ci-dessous sont ceux de l'agent ; ils lui ont été présentés le
2026-12-22 et restent à confirmer par lui avant la fusion.

## Contexte

- Mamat : « il faut que moi super admin puisse ajouter des order depuis le BO
  dont le paiement ninflut pas la caisse pos ».
- Puis, le même jour : « il faut rajouter des invoice outstanding pour
  aujourdhui au staff Dani 1 capuccino et a Ari 1 latte ». Ce jour-là, aucun
  shift n'était ouvert en production.
- Relevé du 2026-12-22 sur la base dev, identique en production : le
  back-office ne crée que des commandes B2B. Une vente non B2B exige une
  session de caisse (contrainte `orders_session_id_required_for_pos`). La
  clôture de shift et le rapport Z comptent les ventes et les paiements par
  session.

## Décision

1. **Mamat** : le super admin peut ajouter une commande depuis le
   back-office. Son paiement n'entre ni dans un tiroir, ni dans un rapport X
   ou Z, ni dans une clôture de shift.
2. **Mamat** : une telle commande peut aussi être laissée non payée, en ardoise
   au nom d'un client (cas du personnel).

## Choix de méthode

Choix de l'agent, pris dans le mandat ; ils ne sont pas des décisions de Mamat.

- **Accès.** Réservé au profil propriétaire (`SUPER_ADMIN`, contrôle
  `is_business_owner_v1`), sans droit délégable. Bouton « New order » de la
  liste des commandes du back-office.
- **Commande.** Origine `backoffice`, sans session, numéro `BO` comme les
  autres commandes du back-office (rapport par origine). Produits simples
  seulement : combos, options, promotions et points de fidélité ne sont pas
  proposés. Client facultatif quand la commande est payée ; un client B2B est
  refusé (circuit B2B). Lignes marquées servies : rien n'est envoyé en cuisine.
- **Prix.** Résolus par le serveur avec le même résolveur que la caisse
  (prix négocié, puis catégorie du client, puis prix public). PB1 calculée
  comme en caisse.
- **Stock.** Déduit comme une vente de caisse (produit suivi ou recette).
- **Payée.** Virement, QRIS, carte ou EDC avec une référence obligatoire, ou
  espèces. La somme doit égaler le total calculé par le serveur. L'écriture
  de vente est celle de la caisse : crédit 4100 et 2110 PB1, débit du compte
  du moyen de paiement. Les espèces débitent le coffre non déposé
  (`CASH_WALLET_UNDEPOSITED`), comme un règlement d'ardoise saisi au
  back-office, jamais le compte des tiroirs ; l'annulation les recrédite au
  même compte.
- **Ardoise.** Client obligatoire, aucun paiement. Même écriture qu'une
  ardoise de caisse : débit créance clients (`POS_RECEIVABLE`), crédit 4100 et
  2110. Elle figure avec les autres ardoises et se règle de la même façon :
  paiement au back-office ou retenue sur salaire (ADR-066).
- **Date.** Le jour de la saisie. Aucune date antérieure.
- **Garde-fous.** Clé d'idempotence obligatoire (même demande rejouée = même
  résultat, autre demande = refus), période fiscale ouverte, trace
  `order.backoffice_created` dans `audit_logs` avec la demande et le résultat.

## Conséquences

- Ces ventes entrent dans les rapports de ventes et dans la comptabilité du
  jour, pas dans les rapports de caisse.
- Leurs paiements n'ont pas de session : comme les règlements d'ardoise saisis
  au back-office, ils ne sont visibles dans les vues de détail que par le
  propriétaire.

## Historique

- Migration `20261222000001_adr077_backoffice_off_till_order.sql`, appliquée
  sur la base dev le 2026-12-22, prouvée par
  `supabase/tests/backoffice_off_till_order.test.sql` (22/22 sur dev le
  2026-12-22). Non appliquée en production à cette date.
