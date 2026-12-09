# ADR-062 — Ajustements et pertes de stock du propriétaire sans seconde vérification

Date : 2026-12-08

Statut : décision de Mamat du 2026-12-08, prise en conversation (« il faut
corriger la double verification pour les action effectuer directement par
moimeme le super admin, comme les stock ajustement ou waste »). Remplace la
règle 2 de l'ADR-041 pour le SUPER_ADMIN ; les autres règles de l'ADR-041
restent en vigueur. La section « Choix de méthode » porte des choix techniques
de l'agent, pris dans le mandat : ils ne sont pas des décisions de Mamat.
Le 2026-12-08, Mamat a confirmé l'un d'eux en conversation (« oui garde
l'auto-approbation ») : le propriétaire peut approuver ou rejeter lui-même ses
déclarations en attente.

## Contexte

L'ADR-041 fait passer chaque ajustement et chaque perte de stock par une
déclaration, puis par l'approbation du propriétaire, et interdit à quiconque
d'approuver ou de rejeter sa propre déclaration. Il laissait ouvert le sort
d'une déclaration soumise par le propriétaire lui-même.

Relevé du 2026-12-08, en lecture seule sur la production V3 :

- deux profils SUPER_ADMIN sont actifs ;
- les 18 ajustements et pertes déclarés par un profil SUPER_ADMIN et approuvés
  l'ont été par l'autre profil SUPER_ADMIN : chaque geste du propriétaire
  demandait une seconde connexion ;
- deux ajustements déclarés par un profil SUPER_ADMIN les 1ᵉʳ et 2 décembre
  attendent encore une approbation.

## Décision

1. Un ajustement ou une perte de stock fait par le propriétaire (rôle
   SUPER_ADMIN) ne passe pas par une seconde vérification : il touche le stock
   dès sa saisie. L'exemption est tracée.
2. Pour les autres rôles, le circuit de l'ADR-041 ne change pas : la
   déclaration attend l'approbation du propriétaire, qui n'est pas le
   déclarant.

## Choix de méthode

- La déclaration reste écrite dans la table des déclarations, puis le serveur
  l'approuve au nom du propriétaire dans la même transaction (famille
  `submit_stock_declaration`). Un refus de cette approbation, par exemple un
  stock insuffisant pour la perte, annule aussi la déclaration : rien n'est
  enregistré et l'écran affiche le refus.
- L'auto-revue est tracée de trois façons : la colonne
  `stock_declarations.self_reviewed`, la métadonnée `self_approved` (ou
  `self_rejected`) et, pour une approbation, l'action d'audit
  `stock.declaration_self_approved`. La table refuse une auto-revue non
  marquée ; seules les fonctions d'approbation et de rejet écrivent le
  réviseur et la marque, et elles réservent l'auto-revue au propriétaire.
- Le propriétaire peut aussi approuver ou rejeter lui-même une déclaration
  qu'il a faite et qui attend encore (familles `approve_stock_declaration` et
  `reject_stock_declaration`). Cela couvre les déclarations soumises avant
  cette décision et celles que crée le comptage du soir de la vitrine quand il
  le fait lui-même : ces dernières gardent leur passage par la file.
- L'exemption s'applique aux quatre gestes du circuit, ajustements et pertes du
  stock comme de la vitrine. Une perte de vitrine saisie à la caisse par le
  propriétaire est donc aussi déduite tout de suite du stock général ; l'écran
  de la caisse installée annonce encore une approbation, il n'est pas modifié
  par ce lot.

## Hors champ

- Le second profil exigé au-dessus de 1 000 000 IDR par la règle 6 de
  l'ADR-055 (écriture manuelle, dépôt bancaire, passage en perte d'une créance
  B2B) s'applique toujours au propriétaire. Cette décision ne le change pas.
- L'inventaire suit toujours l'ADR-038.

## Conséquences

- Les pertes et corrections du propriétaire entrent au stock et au grand livre
  au moment où il les saisit : elles ne surévaluent plus la marchandise
  pendant l'attente.
- Un geste du propriétaire n'a plus de second regard. La trace reste
  relisible dans la table des déclarations et dans `audit_logs`.

## Réversibilité

Rendre la seconde vérification au propriétaire demande un nouvel ADR et une
nouvelle version des fonctions de déclaration. Les déclarations exemptées
restent reconnaissables à leur marque d'auto-revue.

## Bilan factuel

Aucune livraison à la date de la décision (2026-12-08). Depuis :

- Migration `20261208000006_adr062_owner_stock_declarations.sql`, appliquée sur
  la base dev le 2026-12-08, prouvée par
  `supabase/tests/adr062_owner_stock_declarations.test.sql` (22/22 sur dev).
- Fusionnée par la PR #840 (`49fcea0c`) le 2026-12-09 ; suite pgTAP complète
  verte sur la PR et sur ce SHA.
- En production le 2026-12-09 : la migration appliquée sans ses suppressions,
  puis le back-office publié, puis les anciennes versions retirées. Relevé dans
  [l'état des environnements](../runbooks/etat-environnements.md) ; aucun
  parcours fait dans l'interface de production. L'écran de la caisse installée
  n'est pas modifié.
