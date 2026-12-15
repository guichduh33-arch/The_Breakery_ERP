# ADR-074 — Un serveur peut ajouter des extras à un article déjà envoyé en cuisine

Date : 2026-12-15

Statut : décision de Mamat du 2026-12-15, prise en conversation (mise en
production sans code manager). Remplace, pour ce seul cas,
la phrase « la modification des modifiers » de la décision D1 de l'ADR-010. Le
reste de l'ADR-010 reste en vigueur.

## Contexte

- Mamat : « que si la commande est deja envoye en cuisine etre capable
  d'ajouter un extra depuis les tablette waiter ».
- ADR-010 D1 : une ligne envoyée en cuisine (`is_locked`) est intouchable, y
  compris ses modificateurs. Les lignes tablette naissent verrouillées.
- Aujourd'hui, un client qui demande un fromage en plus après l'envoi oblige le
  serveur à commander une nouvelle ligne de produit, ou à passer par le
  manager.
- Une ligne séparée « extra » n'est pas possible proprement : un extra n'est
  pas un produit, et le paiement (prix, déstockage des ingrédients d'extras,
  rapports, remboursements) lit les extras sur la ligne du produit.

## Décision

1. **Ajout seulement.** Depuis la tablette, le serveur peut ajouter des options
   d'un groupe à choix multiple (« Extra ») à une ligne déjà envoyée, par la RPC
   `add_order_item_extras_v1`. Il ne peut ni retirer ni remplacer une option :
   retirer reste le flux d'annulation manager de l'ADR-010.
2. **Pas de PIN manager.** Un ajout ne fait que monter l'addition et ne retire
   rien à la cuisine. Il est tracé dans `audit_logs`
   (`order.item_extras_added`) avec le serveur, la ligne et les options.
3. **Prix et stock suivent la ligne.** Les extras ajoutés rejoignent
   `order_items.modifiers` ; `line_total`, `modifiers_total` et
   `modifier_ingredients_deducted` sont recalculés par le serveur avec les
   résolveurs du money-path (`_resolve_line_price_v2`,
   `_resolve_modifier_ingredients_v1`). Le paiement n'a rien à changer.
4. **La cuisine est prévenue par un ticket « + EXTRA ».** La tablette imprime
   un ticket additionnel sur la station de la ligne. Le statut cuisine de la
   ligne ne change pas.
5. **Périmètre.** Commandes tablette non payées (`pending_payment`, `draft`),
   hors facture en compte. Refusé sur une ligne annulée, offerte par une
   promotion, remisée, ou un combo. En ligne seulement, comme l'ajout
   d'articles.

## Conséquences

- Le KDS affiche les extras de la ligne, ajout compris, mais ne distingue pas
  l'ajout tardif : le ticket imprimé est le signal.
- Les rejeux sont idempotents par clé (`order_item_extras_idempotency_keys`).
- Un même extra peut figurer plusieurs fois sur une ligne : une entrée par
  unité, affichée « 2× Libellé ».
