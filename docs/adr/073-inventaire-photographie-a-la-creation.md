# ADR-073 — L'inventaire photographie le stock au moment de sa création

Date : 2026-12-14

Statut : décision de Mamat du 2026-12-14, prise en conversation. Remplace la
décision 1 de l'ADR-038 ; les décisions 2 et 3 de l'ADR-038 restent en vigueur.

## Contexte

- Mamat : « il faut que la validation du stock opname soit toujours considérée
  au moment où le stock opname a été créé ».
- L'inventaire `OPN-20261213-0010` a été créé le 2026-12-13 à 22:03, compté le
  soir, puis finalisé le 2026-12-14 à 10:33. La finalisation de l'ADR-038 pose le
  stock à la quantité comptée contre le stock du moment de la finalisation. Les
  productions et ventes du matin du 14 ont donc été effacées : 102 produits
  faux, corrigés le jour même en production par des mouvements de correction
  rattachés à cet inventaire.
- Le comptage se fait le soir (ADR-058) ; la finalisation peut arriver le
  lendemain, après l'ouverture. Le stock du moment de la finalisation n'est pas
  celui qui a été compté.

## Décision

1. **La finalisation d'un inventaire corrige le stock tel qu'il était au moment
   de la création de l'inventaire.** Pour chaque produit compté, l'écart appliqué
   est la quantité comptée moins le stock à la création. Tous les mouvements
   enregistrés depuis la création (ventes, productions, pertes, réceptions)
   restent appliqués par-dessus.

2. Après finalisation, le stock d'un produit compté vaut donc la quantité comptée
   plus les mouvements enregistrés depuis la création de l'inventaire.

## Ce qui ne change pas

- L'écart du comptage reste visible sur la ligne et dans le mouvement (ADR-038,
  décision 2).
- Le propriétaire finalise, y compris ce qu'il a compté (ADR-038, décision 3).
- Le comptage à l'aveugle, la revue obligatoire, chaque ligne comptée.

## Conséquences

- La famille `finalize_opname` reçoit une nouvelle version. Le stock à la
  création se reconstitue depuis le ledger : stock courant moins la somme des
  mouvements postérieurs à la création de l'inventaire.
- Un mouvement enregistré pendant le comptage, entre la création et le comptage
  physique de l'article, est compté deux fois si l'article a déjà quitté ou
  rejoint l'étagère avant d'être compté. C'est le prix assumé de la règle :
  l'inventaire doit être créé au moment où le comptage commence.
- Le résultat peut être négatif si les sorties enregistrées depuis la création
  dépassent le compté plus les entrées. La finalisation ne le refuse pas : le
  ledger contient déjà ces sorties.
- La date de rattachement d'un mouvement est son horodatage d'enregistrement. Une
  vente hors ligne rejouée après la création compte comme postérieure.
- Les inventaires déjà finalisés gardent leurs mouvements d'origine.
- L'ancienne version est retirée dans la même migration : la finalisation échoue
  dans le back-office tant qu'il n'appelle pas la nouvelle version, sans écrire
  de stock faux.

## Réversibilité

Revenir à la règle de l'ADR-038 demande un nouvel ADR et une nouvelle version de
la fonction. Les mouvements émis portent dans leurs métadonnées le stock lu à la
finalisation, le stock reconstitué à la création et la somme des mouvements
intermédiaires : l'effet de chaque finalisation reste reconstituable.
