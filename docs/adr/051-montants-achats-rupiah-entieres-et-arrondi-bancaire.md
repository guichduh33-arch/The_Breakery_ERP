# ADR-051 — Montants d'achat en rupiah entières et écart d'arrondi bancaire

Date : 2026-11-29

Statut : décisions de Mamat du 2026-11-28 ; décision 2 remplacée par ADR-054
(2026-12-02). La section « Choix de méthode »
porte des choix techniques de l'agent, pris dans le mandat : ils ne sont pas
des décisions de Mamat.

## Contexte

Au relevé de production du 2026-11-28, 33 bons de commande, 31 réceptions et
22 paiements fournisseurs portent des centimes. La cause : des prix unitaires
saisis hors taxe à partir d'un prix TTC (`32 400 000 / 1,11`), et une PPN
arrondie au centime. Un bon facturé 32 400 000 IDR est ainsi enregistré
32 399 999,79.

La banque paie en rupiah entières. Au rapprochement bancaire, un paiement de
948 603,59 au grand livre face à 948 603 sur le relevé était refusé : l'écran ne
connaissait que le frais (la banque prélève plus), pas l'arrondi (la banque
paie un peu moins ou un peu plus). Aucun compte d'arrondi n'existait.

## Décision

1. **Les montants d'achat s'expriment en rupiah entières** : total de ligne,
   escomptes, port, PPN et total du bon, donc aussi les réceptions et les
   paiements qui en découlent.
2. **Un écart de moins d'un rupiah entre la banque et le grand livre se solde
   au rapprochement comme un arrondi.**
3. **L'arrondi est porté sur un compte dédié créé à cet effet : 4960
   « Rounding differences »**, qui reçoit les gains comme les pertes
   d'arrondi.

## Choix de méthode

- Le rapprochement gagne un type d'écriture `rounding` (famille
  `bank_reconciliation_post`). Il suit le patron du frais sur un mouvement
  existant : les lignes déjà au grand livre restent telles quelles, seul
  l'écart est passé, puis tout est rapproché ensemble.
- L'écart est strictement inférieur à 1 Rp, dans un sens ou dans l'autre, et
  jamais entre une entrée et une sortie. La contrepartie est imposée (4960) :
  l'opérateur ne la choisit pas.
- Les 22 paiements fournisseurs déjà saisis avec des centimes ne sont pas
  modifiés (grand livre append-only, ADR-048) : ils se soldent par ce type
  d'écriture au rapprochement.
- La décision 1 (prévention sur les nouveaux bons) se livre dans une PR
  distincte : elle touche la création, la modification et la réception des
  bons, et leurs tests.

## Conséquences

- Les bons reçus non payés qui gardent des centimes se paient au montant exact
  du reste dû ; l'écart avec le relevé se solde au rapprochement.
- Le compte 4960 doit apparaître dans les états comme produit divers ; son solde
  reste de l'ordre de quelques rupiah.

## Bilan factuel

Relevé du 2026-11-29, sur la base de développement seulement. Migration
`20261129000001_bank_reconciliation_rounding.sql` appliquée en dev ; test pgTAP
`bank_reconciliation_rounding.test.sql` exécuté : 19 sur 19. La décision 1
n'est pas encore livrée. Rien n'est publié en production à cette date.
