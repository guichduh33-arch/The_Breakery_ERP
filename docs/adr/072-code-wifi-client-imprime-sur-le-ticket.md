# ADR-072 — Le ticket de caisse porte un code Wi-Fi client à usage limité

Date : 2026-12-14

Statut : décisions de Mamat du 2026-12-13, prises en conversation. Non livré.

## Contexte

- Mamat, 2026-12-13 : « Je souhaite supprimer le réseau wifi staff et leur
  bloquer l'accès au wifi clients. Pour éviter la circulation des non clients
  on pourrait intégrer un code wifi hotspot au ticket du clients. Car si je
  donne les bon de connexion au staff destiné au clients il vont les
  utiliser. »
- Le Wi-Fi clients est aujourd'hui ouvert. Les téléphones changent d'adresse
  matérielle d'un réseau à l'autre : bloquer un appareil ne suffit pas, il
  revient sous une autre adresse.
- Le contrôleur Wi-Fi sait créer des lots de codes à durée et nombre
  d'appareils limités, et les expose par son API.

## Décision

1. **Un code par vente payée**, imprimé sur le ticket client. Pas de bons
   papier distribués à part : le personnel les utiliserait.
2. **Un code ouvre le Wi-Fi clients à un seul appareil, pour une durée
   limitée**, et expire à la fermeture du jour.
3. **Une réimpression rend le même code** : réimprimer ne fabrique pas de code
   supplémentaire.
4. **Le ticket ne dépend jamais du Wi-Fi** : vente hors ligne, réserve vide ou
   service lent, le ticket sort sans code.

## Choix de méthode

- **Réserve en base.** Les codes sont créés par lots quotidiens dans le
  contrôleur, puis importés dans une table privée. Une vente réserve le plus
  ancien code encore valable au moins quinze minutes ; le code reste lié à la
  vente.
- **Import par un script local**, lancé depuis une machine qui joint le
  contrôleur et la base. Ses identifiants viennent de variables
  d'environnement, jamais du dépôt. Sans option explicite, il n'appelle rien.
- **Réservation au moment d'imprimer**, par la caisse, après la confirmation
  serveur de la vente, avec un délai court au-delà duquel le ticket sort sans
  code.

## Conséquences acceptées

- Un client qui paie hors ligne n'a pas de code.
- Le portail du Wi-Fi clients doit passer en authentification par code dans
  le contrôleur ; tant que ce n'est pas fait, le code imprimé ne sert à rien.
- Les appareils de service qui utilisaient le Wi-Fi clients doivent passer
  sur un autre réseau avant ce changement.
- Les valeurs exactes envoyées à l'API du contrôleur se vérifient sur sa
  version installée avant le premier lot réel.

## Réversibilité

Arrêter le script d'import : la réserve se vide d'elle-même à la fermeture,
la caisse n'obtient plus de code et le ticket sort sans ligne Wi-Fi. Repasser
le portail du contrôleur en accès libre rend le Wi-Fi ouvert. Supprimer la
table et ses deux fonctions demande une migration qui les retire.

## Bilan factuel

- 2026-12-14 : implémentation proposée en PR brouillon, non fusionnée, non
  appliquée sur aucune base.
