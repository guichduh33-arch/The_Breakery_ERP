# ADR-072 — Le ticket de caisse porte un code Wi-Fi client à usage limité

Date : 2026-12-14

Statut : décisions de Mamat du 2026-12-13 et du 2026-12-14, prises en
conversation. Non livré.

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
- Mamat, 2026-12-14 : « le code wifi doit etre disponible avant le paiement
  car certain clients paie au depart, puis le code doit etre valable pour 2
  devices max », puis « que sur les commande dine in et seulement 1 ticket
  disponible pour 2 device max pendant 2 h ».

## Décision

1. **Un seul code par commande sur place** (dine-in), jamais pour une vente à
   emporter, livrée, B2B ou annulée. Pas de bons papier distribués à part :
   le personnel les utiliserait.
2. **Le code se donne avant paiement** : le client attablé qui paie en partant
   le reçoit sur un petit ticket « Wi-Fi code » imprimé depuis la tablette, et
   sur l'addition. Le ticket payé le porte aussi.
3. **Un code ouvre le Wi-Fi clients à deux appareils au plus, pendant deux
   heures**, et expire à la fermeture du jour.
4. **Une réimpression rend le même code** : ticket Wi-Fi, addition et ticket
   payé d'une même commande portent le même code.
5. **Le ticket ne dépend jamais du Wi-Fi** : vente hors ligne, réserve vide ou
   service lent, le ticket sort sans code.

## Choix de méthode

- **Réserve en base.** Les codes sont créés par lots quotidiens dans le
  contrôleur, puis importés dans une table privée. Une vente réserve le plus
  ancien code encore valable au moins quinze minutes ; le code reste lié à la
  commande. Une commande ouverte doit avoir au moins un article.
- **Import par un script local**, lancé depuis une machine qui joint le
  contrôleur et la base. Ses identifiants viennent de variables
  d'environnement, jamais du dépôt. Sans option explicite, il n'appelle rien.
- **Réservation au premier ticket imprimé** : « Wi-Fi code » ou addition sur
  une commande enregistrée (tablette, ou panier de caisse rattaché à une
  commande), sinon ticket payé. Délai court au-delà duquel le ticket sort sans
  code. La caisse (`payments.process`) et la tablette (`sales.create`) peuvent
  réserver.
- **Nombre d'appareils et durée réglés dans le lot du contrôleur** (deux
  appareils et 120 minutes par défaut dans le script d'import).

## Conséquences acceptées

- Un client qui paie hors ligne n'a pas de code.
- Un panier de caisse jamais enregistré n'a pas de code sur son addition : il
  faut d'abord enregistrer la commande.
- Une commande annulée garde son code dans la réserve, mais il n'est plus
  imprimé ; il reste valable dans le contrôleur jusqu'à son expiration.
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

- 2026-12-14 : implémentation proposée en PR brouillon, non fusionnée ;
  migration appliquée sur la base de test seulement, avec l'accord de Mamat.
- 2026-12-14 : code avant paiement, sur place seulement, deux appareils, sur
  demande de Mamat ; base de test mise à jour.
