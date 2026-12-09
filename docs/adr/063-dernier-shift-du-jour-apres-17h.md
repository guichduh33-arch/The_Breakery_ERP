# ADR-063 — Le dernier shift du jour est celui qui ferme après 17 h

Date : 2026-12-09

Statut : décision de Mamat du 2026-12-09, prise en conversation. **Remplace
partiellement l'ADR-058** : seule la définition du « dernier shift du jour »
(section « Choix de méthode ») change. Les décisions de l'ADR-058 restent.

## Contexte

L'ADR-058 définit le dernier shift du jour comme « un shift dont la clôture
ne laisse aucun autre shift ouvert sur aucun terminal ». L'interrupteur du
comptage de vitrine a été allumé en production le 2026-12-09 à 00 h 21.

Relevé du 2026-12-09, en lecture seule sur la production V3 : depuis le
2026-12-07, tous les shifts sont ouverts sur la même caisse, l'un après
l'autre. Le shift du soir s'ouvre après la fermeture du shift du midi. Le
2026-12-08, le shift du midi a fermé à 14 h 36 et celui du soir à 17 h 57.

Avec cette définition, chaque shift est seul au moment de fermer : chacun est
pris pour le dernier. Le 2026-12-09, le shift du midi n'a pas pu fermer sans
comptage de vitrine.

## Décision

1. **Le comptage de vitrine n'est exigé qu'à la clôture d'un shift faite à
   17 h ou plus tard, heure de la boutique, le jour métier d'ouverture du
   shift.** Un shift fermé un jour suivant celui de son ouverture est aussi
   concerné.
2. Les autres conditions de l'ADR-058 restent : aucun autre shift ouvert sur
   aucun terminal, interrupteur allumé, au moins un produit de vitrine dont le
   comptage est obligatoire. Un seul comptage par jour.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- **L'heure limite est un réglage de la base** (configuration générale),
  17 h par défaut. Aucun écran ne la modifie : un changement passe par une
  migration.
- **L'heure de la boutique** est celle du fuseau de session PostgreSQL, comme
  le jour métier de l'ADR-058.
- **La caisse installée ne change pas.** La fonction de clôture appelée par la
  caisse relaie vers la nouvelle version, qui porte la règle.

## Conséquences

- Le shift du midi se ferme sans comptage de vitrine.
- Un jour où le dernier shift ferme avant 17 h, aucun comptage n'est exigé :
  la réserve Delight du lendemain ne se forme pas ce jour-là.
- Si deux shifts sont ouverts après 17 h, le premier qui ferme n'attend pas le
  comptage ; le dernier l'attend.
