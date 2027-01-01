# ADR-079 — Les almonds faits avec du frais sortent de la vitrine, et le propriétaire voit le surplus du comptage

Date : 2027-01-01

Statut : décision de Mamat du 2027-01-01, prise en conversation (« lance la
version complète avec les almonds faits du frais »), puis précisée le même jour :
« le signalement doit d'abord être signalé que au super admin dans la page de
report ».

**Complète l'[ADR-058](058-comptage-vitrine-cloture-et-reserve-delight.md)**
sans changer ce que la caisse montre. L'[ADR-067](067-production-saisie-apres-le-comptage-hors-vitrine.md)
reste entier.

## Contexte

Exemple entièrement fictif. Un atelier transforme deux pièces du produit A
en produit B. Si la vitrine conserve ces deux pièces dans son compteur, le
comptage peut faire apparaître une perte apparente sur A. Si la fabrication
de B est saisie le lendemain, un surplus peut apparaître sur B.

La recette retire déjà le produit de base du stock général. Rien ne le retirait
de la vitrine : un Croissant frais devenu almond passait pour une perte.

## Décision

1. **À la saisie d'une production d'almonds, l'équipe indique combien de pièces
   viennent du frais.** Ces pièces sortent de la vitrine du produit de base.
2. Le stock général ne change pas : la recette l'a déjà retiré.
3. **Les pièces en trop du comptage du soir sont signalées d'abord au super admin
   seulement**, dans sa page de rapport. La caisse ne montre rien et ne demande
   rien.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des décisions
de Mamat.

- La question se pose pour tout produit dont la recette contient un produit de
  vitrine alimenté par la production, pas pour une liste de noms. Le back-office
  exige une réponse ; zéro est une réponse. Une case laissée vide sans signal
  reproduirait l'oubli.
- Le nombre de pièces fraîches ne dépasse pas ce que la recette consomme, ratés
  compris.
- Sur un jour déjà compté, la vitrine ne bouge pas, comme pour l'ADR-067. Une
  trace d'audit garde la quantité.
- L'annulation d'une production rend les pièces à la vitrine, sauf si un
  comptage de ce produit a eu lieu depuis : ce comptage a déjà réglé la vitrine.
- La page retenue est « Risk & Exceptions » (`/backoffice/controls`), déjà
  réservée au super admin, en vue du jour et de la semaine. Le refus aux autres
  rôles se fait aussi côté serveur.
- Le surplus montré concerne les produits alimentés par la production, à partir
  d'une pièce entière, avec la quantité attendue et la quantité comptée. C'est
  une lecture : elle ne bloque pas la clôture et ne change aucun stock.
- Correction jointe : une production datée d'un jour déjà compté, saisie plus
  tard, entrait quand même en vitrine. La date était posée après le versement.
  Un lot rejoué conserve son résultat. Une clé de ligne déjà consommée dans
  un nouveau lot fait échouer ce lot en entier, avant tout rattachement.
- Le comptage, la prise et la restitution partagent le verrou du produit de
  base. Les instants de prise et de comptage sont relevés sous ce verrou.

## Limites connues

- L'écran de production de la cuisine ne pose pas encore la question du frais.
- Une recette qui contient deux produits de vitrine alimentés par la production,
  ou qui les contient par une sous-recette, ne pose pas la question.
- Les comptages et les pertes déjà enregistrés ne sont pas recalculés.

## Réversibilité

Gestes de retour : publier le back-office précédent, puis
une migration qui retire les fonctions neuves et remet le corps précédent du
helper de versement en vitrine et de l'ancienne fonction de production par lot.
Cette dernière reste en place et relaie vers la neuve : la cuisine et les onglets
déjà ouverts continuent de marcher. Les mouvements de vitrine déjà enregistrés sont gardés,
et la valeur ajoutée au type de mouvement ne se retire pas.
