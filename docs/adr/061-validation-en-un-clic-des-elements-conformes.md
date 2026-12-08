# ADR-061 — Validation en un clic des éléments conformes

Date : 2026-12-08

Statut : décision de Mamat du 2026-12-08, prise en conversation. Complète
l'ADR-060 (page Contrôles du propriétaire).

## Contexte

Relevé du 2026-12-08, en lecture seule sur la production V3, sur 30 jours :
le propriétaire a validé lui-même 358 rapprochements bancaires, 89
déclarations de perte et 60 étapes d'approbation de dépenses. La plupart de
ces validations ressemblent à celles déjà faites.

Sur 60 jours, les refus de pertes portaient sur une perte en double, une
perte sans motif et des pertes « sans photo ». L'application ne garde pas de
photo des pertes.

## Décision

1. La page Contrôles range à part les éléments « conformes » de trois files :
   rapprochements bancaires, déclarations de perte, dépenses en attente.
2. Le propriétaire les valide en un clic, par lot. Il reste le validateur
   dans la piste d'audit. Le système ne valide rien seul. Les règles du
   second acteur (ADR-055) ne changent pas.
3. Une perte peut être conforme sans photo. La photo reste un contrôle du
   propriétaire, hors application.
4. Un élément non conforme reste dans sa file habituelle, avec la raison qui
   l'écarte.

## Règles de conformité

Elles se règlent sur les données ; un changement de seuil est un choix de
méthode, mesuré avant d'être livré.

- **Rapprochement bancaire** : une ligne du relevé et une ou plusieurs
  écritures du compte bancaire, sans autre candidat possible, de même montant
  exact. Cas couverts : même jour ; date décalée de 5 jours au plus ; un
  virement qui règle plusieurs paiements du même fournisseur (3 jours au
  plus). Un écart d'arrondi reste manuel.
- **Perte** : motif rempli ; pas d'autre perte du même produit le même jour ;
  quantité au plus égale à la quantité en stock au moment de la
  déclaration ; valeur au plus 100 000 IDR ; déclarée par un autre que le
  propriétaire.
- **Dépense** : catégorie utilisée au moins 5 fois sur les 90 jours
  précédents ; montant au plus égal au 80ᵉ centile de la catégorie sur ces
  90 jours, et au plus 5 000 000 IDR ; justificatif joint ou dépense
  exemptée ; créée par un autre que le propriétaire.

## Choix de méthode (agent)

- Une fonction de la base, en lecture seule et réservée au SUPER_ADMIN,
  liste les éléments conformes. Le clic appelle, élément par élément, les
  fonctions de validation déjà en service : leurs droits, leur PIN et leur
  audit s'appliquent sans changement.
- Mesure du 2026-12-08 sur 60 jours : 22 dépenses sur 90 auraient été
  conformes.
