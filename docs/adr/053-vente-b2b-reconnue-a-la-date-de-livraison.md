# ADR-053 — Une vente B2B entre dans les rapports de ventes à sa date de livraison

Date : 2026-12-02

Statut : décision de Mamat du 2026-12-02. Remplace la décision 1 de l'ADR-049
(vente B2B à la date de commande). Les décisions 2 et 3 de l'ADR-049 restent
valables.

## Contexte

Depuis l'ADR-049, une commande B2B entre dans les rapports de ventes à sa date
de commande, livrée ou non, impayée ou soldée. Le 2026-12-02, Mamat demande
qu'elle y entre à sa date de livraison.

La date de livraison est la confirmation du retrait de la marchandise
(`b2b_delivered_at`). C'est aussi le moment où le stock général est déduit. Le
retrait peut être annulé : la date redevient vide.

Relevé en production du 2026-12-02, sur les 309 commandes B2B présentes dans
les rapports de ventes :

- 117 commandes créées dans l'ERP, toutes livrées. 47 ont été livrées un autre
  jour que leur commande, pour 18 903 500 IDR ; 3 d'entre elles changent de
  mois.
- 192 commandes importées (septembre et octobre 2026, `created_via = 'import'`)
  n'ont aucune date de livraison : elles sont antérieures au suivi des
  retraits.

## Décision

1. **Une vente B2B livrée entre dans les rapports de ventes à sa date de
   livraison**, qu'elle soit impayée ou soldée. Le règlement ne déplace pas la
   vente.
2. **Une vente B2B pas encore livrée n'entre dans aucun rapport de ventes**,
   même payée d'avance. Si son retrait est annulé, elle en ressort.
3. **Une commande B2B importée, sans suivi de livraison, garde sa date de
   commande.**
4. **Seuls les rapports changent.** L'écriture comptable de la vente B2B garde
   sa date de commande.

Les décisions 2 et 3 de l'ADR-049 restent en vigueur : une commande B2B annulée
n'entre dans aucun rapport de ventes ; la règle des ventes de caisse ne change
pas.

## Conséquences

- Tous les rapports qui lisent la règle partagée suivent ensemble : ventes du
  jour, dashboard, ventes par catégorie, par produit, par client, marges et
  autres.
- Les jours passés changent : une commande livrée un autre jour que sa commande
  passe au jour de sa livraison. C'est l'effet voulu.
- **Le rapport des ventes et le grand livre peuvent placer la même vente B2B à
  deux dates différentes** : livraison d'un côté, commande de l'autre. C'est
  l'écart que l'ADR-049 avait refermé ; Mamat le rouvre en connaissance de cause
  (choix « rapports seulement » du 2026-12-02). Déplacer l'écriture comptable
  demanderait une autre décision.
- **Le rapport PB1 ne change pas.** Il lit toujours sa copie figée
  `reporting_private.pb1_recognized_sales_v1` (ADR-049).
- Les écrans B2B (commandes, factures, encours) ne lisent pas la règle
  partagée : ils ne changent pas.
- Le rapport Production vs Sales garde sa propre sélection B2B : il comptait
  déjà les commandes B2B livrées, au jour de leur livraison, et ignorait déjà
  les commandes importées sans livraison. Sa date B2B rejoint donc celle des
  autres rapports ; les commandes importées restent hors de ce rapport, comme
  avant cette décision.

## Mise en œuvre

Migration `20261202000001_b2b_sales_recognized_at_delivery_date.sql` : la
projection partagée `reporting_private.recognized_sales_v2` est remplacée en
place, avec la même liste de colonnes, pour la même raison qu'à l'ADR-049.
Preuves : `supabase/tests/b2b_sales_recognized_at_delivery_date.test.sql`, et
`supabase/tests/b2b_sales_recognized_at_order_date.test.sql` adapté.

## Réversibilité

Revenir à la règle de l'ADR-049 demande un nouvel ADR, puis une migration qui
redonne à la projection partagée la définition de la migration
`20261126000020_b2b_sales_recognized_at_order_date.sql`. Aucune donnée n'est
modifiée par cette décision : seules les lectures changent.

## Bilan factuel

Relevé du 2026-12-02, vers 14 h 10 (UTC+8), en production. Avant l'écriture,
la projection de production portait encore la règle de l'ADR-049. Migration
appliquée telle quelle sous la version `20261202140840`, après le pgTAP vert de
`cd0051ef` (run `46809694174`). Après : définition et droits égaux au dev
(`md5` de la définition `050bb02a…`). Ventes B2B lues dans la projection :
octobre passe de 146 commandes pour 36 787 000 IDR à 143 pour 36 252 000 IDR,
novembre de 111 pour 33 661 500 IDR à 114 pour 34 196 500 IDR, décembre
inchangé. Aucun écran de rapport ouvert en production. Preuves datées :
`docs/runbooks/etat-environnements.md`.

Le même jour, le fichier de migration cité dans « Mise en œuvre » a été
renommé `20261202000003_b2b_sales_recognized_at_delivery_date.sql` : son numéro
était déjà porté par la migration du rapprochement bancaire hors période. Seul
le nom du fichier change ; son contenu et les bases ne changent pas.
