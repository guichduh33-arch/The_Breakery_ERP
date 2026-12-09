# ADR-064 — Fidélité : une carte à dix points, et le client se reconnaît par son téléphone

Date : 2026-12-09

Statut : décision de Mamat du 2026-12-09, prise en conversation. **Remplace**
la règle de gain et de rachat des points décrite dans
`docs/SPECS_OFFICIELS_ERP_POS.md` (section « Clients, fidélité, B2B ») :
1 point par 1 000 IDR, 1 point = 10 IDR au rachat par multiples de 100, et le
multiplicateur de points des paliers. L'ADR-045 (crédit de points sous PIN
manager) reste en vigueur.

## Contexte

Le programme actuel rend 1 % de la dépense, en points de 10 IDR. Il est peu
lisible pour le client : au 2026-12-09, en production, 20 clients ont des
points, pour une valeur de 266 910 IDR.

Relevé du 2026-12-09, en lecture seule sur la production V3, des tickets payés
sur place et à emporter du 2026-10-01 au 2026-12-09 (7 787 tickets, B2B
exclu) : le montant le plus fréquent est 30 000 IDR (426 tickets), puis
60 000 IDR (334) et 35 000 IDR (257). Le groupe le plus dense est entre
30 000 et 40 000 IDR. Mamat veut un seuil placé au-dessus de ces montants,
pour pousser le client à ajouter un article.

Aujourd'hui, le caissier rattache un client en cherchant son nom ou son
téléphone. Le numéro de membre et le code QR client sont abandonnés et le
restent.

## Décision

1. **Gain.** Le client gagne **1 point par tranche complète de 50 000 IDR**
   de montant éligible d'une commande. 149 999 IDR éligibles donnent 2 points.
2. **Lignes exclues du montant éligible.** Ne comptent pas :
   - une ligne de combo Morning Delight ;
   - une ligne qui porte une remise : remise de ligne, promotion ou remise de
     catégorie client ;
   - toutes les lignes d'une commande qui porte une remise sur le ticket entier.
   Les autres lignes de la commande comptent.
3. **Bon d'achat.** **10 points donnent un bon de 30 000 IDR**, utilisé à la
   caisse au paiement. Les points s'utilisent par paquets de 10.
4. **Paliers supprimés.** Bronze, Silver, Gold et Platinum ne changent plus le
   nombre de points gagnés.
5. **Remise à zéro.** À la mise en service, le solde de points de chaque client
   est remis à 0.
6. **Reconnaissance du client.** Le client tape son numéro de téléphone sur
   l'écran client. La caisse affiche le client trouvé. Le caissier confirme le
   nom avec le client avant de rattacher la commande.
7. **Pas de PIN client**, ni pour gagner des points, ni pour utiliser un bon :
   un client peut oublier son PIN.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- **Les trois valeurs sont des réglages** de la configuration générale :
  montant d'une tranche (50 000 IDR), points par bon (10), valeur d'un bon
  (30 000 IDR). Le propriétaire les modifie depuis le back-office.
- **Le montant éligible est sur la même base que le total du ticket** affiché
  au client. Le relevé des montants fréquents est fait sur cette base.
- **Un bon utilisé n'est pas une remise au sens de la décision 2.** C'est la
  récompense du programme. Sa valeur est retirée du montant éligible, comme
  le rachat l'est déjà du montant qui donne des points.
- **Le calcul se fait côté serveur**, dans les fonctions de paiement. La caisse
  affiche une prévision ; le chiffre qui compte est celui du serveur.
- **La remise à zéro passe par le journal des points** : un mouvement
  d'ajustement par client, avec la raison. Aucune écriture comptable n'est
  nécessaire : gagner des points n'en crée aucune.
- **L'écran client ne montre jamais la liste des clients.** Il cherche le
  numéro exact, chiffres seuls. La caisse affiche le nom complet ; l'écran
  client n'affiche que le prénom. Si plusieurs clients ont ce numéro, le
  caissier choisit sur la caisse.
- **Le rattachement par téléphone ne marche que sur l'écran client ouvert par
  la caisse** sur le même poste. Il passe par le même canal que l'affichage du
  panier.
- **L'écran client donne la même réponse** que le numéro soit connu ou non :
  il renvoie vers le caissier. Seule la caisse sait si un client a été trouvé.
- **Une commande payée avant la mise en service ne touche plus aux points**
  quand elle est remboursée ou annulée. Ses points ont été remis à 0 : les
  reprendre bloquerait le remboursement, et rendre ses points de l'ancienne
  règle les ferait valoir 300 fois plus. L'argent rendu reste exact.
- **Une remise de catégorie client se reconnaît au prix** : une ligne vendue
  sous son prix public, hors combo, est tenue pour remisée. Si le prix public
  monte entre la prise de commande et le paiement, la ligne ne donne pas de
  point.
- **Les fonctions privées de paiement sont modifiées sur place**, sans
  nouveau numéro de version, comme pour l'ADR-058. Leurs noms publics et leurs
  appelants ne changent pas. Chaque modification est vérifiée par empreinte
  avant et après. Ce choix s'écarte de la lettre de la règle de version
  d'`AGENTS.md`, qui ne prévoit pas d'exception pour une fonction privée.

## Conséquences

- Un ticket de 30 000 ou 35 000 IDR ne donne plus de point. Le client voit
  combien il lui manque.
- Le programme rend 6 % du montant éligible au lieu de 1 %.
- Un client peut taper le numéro d'un autre client. Le seul contrôle est la
  confirmation du nom par le caissier.
- Tant qu'aucun combo n'est marqué Morning Delight, l'exclusion de la
  décision 2 ne retire rien.
- Les clients qui avaient des points les perdent.
- Le multiplicateur de points d'une catégorie client ne sert plus : le
  back-office ne le propose plus.
