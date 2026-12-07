# Comptage de vitrine avant clôture et réserve Delight — spécification d'exécution

Cette spécification met en œuvre l'[ADR-058](../adr/058-comptage-vitrine-cloture-et-reserve-delight.md),
qui l'exige. Elle est rédigée par l'agent, relue indépendamment, et supprimée à
la livraison du chantier ; son résiduel éventuel ira dans le bilan factuel de
l'ADR. Elle cite les fonctions par famille. Toute nouvelle version part du
corps live (`pg_get_functiondef`), jamais d'un fichier de migration.

Les choix marqués **(choix de l'agent)** sont pris dans le mandat. Ce ne sont
pas des décisions de Mamat ; ils peuvent être revus sans nouvel ADR tant qu'ils
restent dans les décisions de l'ADR-058. Les lectures marquées
**(interprétation de l'agent)** appliquent une décision dont la lettre ne
tranche pas le cas.

## 1. Point de départ (relevé du 2026-12-07)

- La vitrine est un cache (`display_stock`, `CHECK quantity >= 0`) sur un
  journal append-only (`display_movements`, enum `display_movement_type` :
  `stock_in`, `sale`, `return_to_kitchen`, `waste`, `adjustment`).
- La seule entrée de marchandise est la mise en vitrine (famille
  `add_display_stock`, droit `display.manage`). L'ajustement, l'annulation ou
  le remboursement d'une vente (helper `_restore_sale_stock`) la remontent
  aussi. La production (familles `record_production`,
  `record_batch_production`) ne la touche pas.
- La vente passe par le helper `_record_sale_stock`, remplacé en place sous
  garde d'empreinte de son corps. Pour un produit de vitrine hors B2B, il
  refuse la vente si la vitrine ne suffit pas (P0002), sans tenir compte de
  `allow_negative`. L'EF `process-payment` traduit tout P0002 en
  `insufficient_stock`.
- Le comptage du soir (famille `submit_display_day_closing`, droit
  `display.count`) enregistre un reste et une perte saisie par produit, pour
  le jour passé par l'écran (veille ou jour courant). Il ne remet pas la
  vitrine au reste compté. Ses pertes passent par
  `stock_private.submit_day_waste` (famille), qui retire de la vitrine. Sa
  quantité attendue vient de la famille `stock_private.display_day_reference`,
  qui choisit une base par SKU écrit en dur.
- La correction d'un comptage (famille `correct_display_day_count`) est
  ouverte à l'auteur et au propriétaire. L'ajustement (famille
  `adjust_display_stock`) est ouvert à `display.manage`, donc au caissier.
- La famille `get_operational_products` rend la quantité de vitrine à tout le
  personnel. Le domaine (`isSellable`) juge un produit vendable d'après cette
  quantité, avec repli sur le stock général : grille, variantes, saisie
  rapide, écran stock, contrôle de vente hors ligne.
- L'approbation d'une perte de vitrine (famille `approve_stock_declaration`,
  ADR-041) écrit une perte au stock général ; le déclarant ne peut pas
  l'approuver.
- La clôture (famille `close_shift`) n'a aucune garde de vitrine. Les shifts
  vivent dans `pos_sessions` (`status` `open` / `closed`, un shift ouvert au
  plus par terminal). La caisse installée appelle les versions courantes de
  `close_shift`, `submit_display_day_closing`, `get_operational_products` et
  `adjust_display_stock`.

## 2. Réglages du produit (base)

**(choix de l'agent)** pour les noms et les valeurs. Quatre colonnes neuves
sur `products`, modifiables au back-office (ADR, « Choix de méthode » : la
règle de fin de journée et la durée sont des réglages du produit) :

| Colonne | Valeurs | Défaut | Sens |
|---|---|---|---|
| `display_day_end_rule` | enum `display_day_end_rule` : `keep`, `discard`, `freeze`, `delight_reserve` | `keep` | Sort du reste au comptage du soir. |
| `display_max_age_hours` | entier > 0, ou NULL | NULL | Durée maximale en vitrine ; NULL = aucune. |
| `display_feed` | enum `display_feed` : `production`, `manual` | `production` | `production` : la production enregistrée alimente la vitrine. `manual` : seule la mise en vitrine l'alimente (décision 3). |
| `display_count_mode` | enum `display_count_mode` : `required`, `optional`, `excluded` | `required` | Place du produit à l'écran de comptage (décisions 8 et 9). |

**(choix de l'agent)** Le combo qui consomme la réserve Delight (ADR, « Choix
de méthode ») est désigné par `products.is_delight_combo` (booléen, défaut
faux, permis seulement si `product_type = 'combo'`).

Les réglages n'ont d'effet que si `is_display_item` est vrai. Les enums sont la
source unique : caisse et back-office lisent les types générés.

**État initial** (décision 5, noms du catalogue au 2026-12-07). Une migration
de données pose ces valeurs par nom exact, ignore un nom absent et lève une
notice avec le nombre de produits touchés par règle. Elle tourne sur dev, puis
en production à la livraison, après un relevé des noms en lecture seule.

| Produits | Règle | Âge max | Alimentation | Comptage |
|---|---|---|---|---|
| Sausage Roll, Baguette 280gr, Pizza Slice | `discard` | — | `production` | `required` |
| Croissant, Chocolatine, Mini Croissant, Mini Chocolatine, Brown Bread, catégorie Sourdough Breads | `freeze` | — | `production` | `required` |
| Croissant Nutella, Cruffin, Croissant Almond, Chocolatine Almond, Mini Almond Croissant, mini choco almond, Danish Raisin, Croffle, les cinq New York Roll | `delight_reserve` | — | `production` | `required` |
| Lemon cheesecake, Passion Fruit Cheesecake, Strawberry Cheesecake, Opera | `keep` | 72 | `manual` | `optional` |
| Catégories Panini et Individual Pastries, Croque-Monsieur, Meat Quiche, Vegetarian Quiche | `keep` | 78 | `production` | `required` |
| Tout produit dont le nom contient « bun » | inchangée | — | inchangée | `excluded` |

**Croffle (ADR-059).** La migration d'état initial le range encore en
`delight_reserve`. Une migration suivante,
`20261207000020_adr059_croffle_from_croissant.sql`, le met hors vitrine et en
`excluded` : chaque Croffle vendu, seul ou en Morning Delight, retire un
Croissant de la vitrine par sa recette.

La fonction de choix de base par SKU disparaît (section 6.2).

## 3. Mouvements de vitrine

**(choix de l'agent)** L'enum `display_movement_type` reçoit quatre valeurs,
ajoutées et jamais retirées :

- `production_in` : entrée par la production enregistrée ;
- `count_adjustment` : remise de la vitrine au reste compté (toujours un
  écart relatif, jamais une valeur absolue) ;
- `freeze` : sortie vers le congélateur au comptage (pas une perte) ;
- `reserve_transfer` : sortie de la vitrine vers la réserve Delight.

**La vitrine peut devenir négative** (décision 3 : la vente d'un produit frais
n'est plus bloquée). Le `CHECK (quantity >= 0)` de `display_stock` est retiré.
Un solde négatif veut dire « vendu avant que la production soit enregistrée » ;
la production suivante le remonte, et le comptage du soir le remet au réel.
C'est la réponse de la spécification à la conséquence « vente avant
l'enregistrement » de l'ADR. La perte déclarée et le retour en cuisine ne
refusent plus pour vitrine insuffisante : leur refus révélait une borne de la
quantité (décision 3).

**Stock général.** `production_in`, `count_adjustment`, `freeze` et
`reserve_transfer` ne touchent ni `products.current_stock`, ni
`stock_movements`, ni la comptabilité (dissociation ; ADR, « Gestes de vitrine
seulement »). Les **pertes**, elles, suivent l'ADR-041 comme aujourd'hui : une
fois approuvées, elles écrivent une perte au stock général.

## 4. Production → vitrine

Le helper interne commun de la famille `record_production` (appelé aussi par
`record_batch_production` et la production cuisine) est remplacé en place : ce
n'est pas un contrat publié. Après l'insertion dans `production_records`, si le
produit est `is_display_item` et `display_feed = 'production'`, elle écrit un
mouvement `production_in` (+ `actual_yield_qty` si renseignée, sinon
`quantity_produced` ; `reference_type 'production_record'`) et augmente
`display_stock`. La famille qui annule une production (`reverted_at`) reçoit
une nouvelle version : elle écrit le `production_in` inverse, même référence.

La mise en vitrine (famille `add_display_stock`) refuse un produit
`display_feed = 'production'` avec `display_fed_by_production` : une même pièce
entrerait deux fois.

## 5. Vente

**Produit seul.** Le helper de vente ne refuse plus un produit de vitrine hors
B2B : il écrit `sale` et diminue `display_stock`, même sous zéro. La vente
seule d'un produit `delight_reserve` est une vente fraîche : elle prend sur la
vitrine, jamais sur la réserve (décision 6). Rien ne change pour le B2B ni pour
le stock général.

**Combo Delight.** Quand le combo vendu est `is_delight_combo`, chaque
composant `delight_reserve` prend sur la réserve du jour métier courant
(section 7), pas sur la vitrine. Le helper ne connaît pas le combo : il reçoit
une source (`display` ou `delight_reserve`). Sa signature change, donc il
devient un helper neuf. Les appelants internes de l'ancien helper (façade
money-path, `pay_existing_order`, finalisation différée) passent au neuf dans
L1. Une RPC publiée ne se réécrit pas en place : l'ancien helper reste donc, en
place, comme un relais vers le neuf (source `display`, sans rejeu), pour les
RPC publiées qui l'appellent encore (enlèvement B2B, import historique). Le
relais ne refuse plus la vitrine : aucun chemin de vente ne garde ce refus
(décision 3). L'import historique n'est pas un chemin de vente : son plan
garde ses propres contrôles. Le jour métier de la réserve, à la vente comme à
la lecture de disponibilité, est la date du jour dans le fuseau de session.
Si la réserve ne suffit pas, la vente est
refusée sans quantité, avec un SQLSTATE propre (choisi libre dans le dépôt par
`db-engineer`) que le masquage des erreurs d'argent conserve. L'EF
`process-payment` le traduit en `delight_reserve_exhausted` ; la caisse dit
« Sold out ».

**Rejeu hors ligne (choix de l'agent).** Une vente hors ligne est déjà
encaissée. Au rejeu (`p_offline_replay`), un combo Delight dont la réserve ne
suffit pas est **accepté** : la réserve tombe à zéro, le manque est écrit dans
`audit_logs` (`delight_reserve.shortfall`) et apparaît au back-office. Le
drain ne s'arrête pas et rien ne part en quarantaine (ADR-018). La caisse ne
propose pas le combo Delight hors ligne, ce qui rend ce cas rare. Aucun `kind`
d'outbox n'est ajouté ni retiré.

**Annulation et remboursement (choix de l'agent).** Le helper de restitution
rend un composant Delight à la réserve d'où il est sorti si ce jour métier n'a
pas encore été compté ; sinon il ne rend rien à la vitrine (la réserve a
expiré). La source est lue sur le mouvement de vente d'origine.

## 6. Comptage du soir

### 6.1 Jour métier

**(choix de l'agent)** Le jour métier d'un comptage est la date d'ouverture
(`opened_at`, fuseau de session) du shift qui ferme la journée. L'écran l'envoie
depuis la session ouverte ; le serveur garde sa fenêtre veille / jour courant.
La garde de clôture (section 8) cherche le même jour. Un shift ouvert le jour D
et fermé après minuit compte donc le jour D.

### 6.2 Quantité de référence

**(interprétation de l'agent)** La référence d'un produit est le solde de la
vitrine au moment de l'envoi. Avec la section 4, ce solde vaut : reste de la
veille gardé en vitrine + production enregistrée du jour − ventes − pertes
déclarées. C'est la « quantité cuisine » de la décision 7, lue à la page
Production (réponse de Mamat du 2026-12-07). Pour les cheesecakes et l'Opera
(`manual`), le solde vient des mises en vitrine, elles-mêmes prises sur la
production du lot : la lettre de la décision 7 vise la production, cette
spécification lit la production passée en vitrine. Leur comptage n'est pas
bloquant (décision 8), l'écart y pèse peu ; Mamat peut demander une autre
lecture sans changer le reste.

Le nouveau comptage n'utilise plus la fonction de choix par SKU ; l'ancien
comptage la garde jusqu'au retrait (L5). `reference_basis` garde ses valeurs
historiques ; les lignes neuves portent `display`.

**Activation et amorçage (choix de l'agent).** Les soldes actuels ne viennent
pas de la production et sont faux. Le chantier a donc un seul interrupteur,
`business_config.display_count_blocks_close` (section 8), qui sépare l'ancien
monde du nouveau :

- **éteint** : l'ancien comptage sert, sur l'ancienne et la nouvelle caisse ;
  le nouveau comptage refuse avec `display_count_not_active` ; la garde de
  clôture ne joue pas ;
- **allumé** : le nouveau comptage sert ; l'ancien refuse avec
  `pos_update_required` ; la garde joue.

L'allumage est un seul geste du propriétaire, fait après le comptage du soir
du jour D (ancien comptage) et avant l'ouverture de D+1 : il remet chaque
produit de vitrine au reste compté de ce comptage par un `count_adjustment`
(motif « amorçage ADR-058 »), puis allume l'interrupteur, dans la même
transaction. Le premier comptage neuf a lieu le soir de D+1, sur des soldes
justes. La nouvelle caisse montre l'écran de comptage qui correspond à l'état
de l'interrupteur.

### 6.3 Ce que voit le caissier

L'écran liste les produits `is_display_item`, actifs, en `required` ou
`optional`. Les `optional` (cheesecakes, Opera) sont marqués facultatifs et
peuvent rester vides (réponse de Mamat du 2026-12-07) ; un rappel sans chiffre
dit de déclarer en perte les pièces de plus de 72 h, par le geste de perte
existant. Les `excluded` (buns) n'y sont pas (décision 9).

Le caissier saisit le nombre de pièces présentes. Pour un produit `freeze`, le
libellé dit « put in the freezer » : tout le reste part au congélateur. Il ne
voit aucune quantité attendue (décision 2). La saisie de perte disparaît de cet
écran : les pertes sortent de l'écart (6.6).

### 6.4 Envoi

La famille `submit_display_day_closing` reçoit une nouvelle version, mêmes
droits (`display.count`, session PIN), clé d'idempotence obligatoire, un seul
comptage par jour (`display_day_already_submitted`).

Le serveur **exige une ligne pour chaque produit `required` actif**
(`display_count_incomplete` sinon) : la liste envoyée par l'écran n'est pas une
preuve. Un produit `optional` absent n'est pas compté ce soir-là : ni écart, ni
sortie, ni âge pour lui. Un produit `excluded` envoyé est refusé.

Dans une seule transaction, pour chaque produit compté :

1. **Écart** = référence − reste compté.
2. **Remise au réel** : `count_adjustment` de (reste compté − référence) si
   l'écart n'est pas nul.
3. **Sortie selon la règle**, sur le reste compté :
   - `discard` : tout le reste est une perte (motif `leftover`) ;
   - `freeze` : tout le reste sort en `freeze` ; pas de perte ;
   - `delight_reserve` : tout le reste sort en `reserve_transfer` vers la
     réserve du jour métier suivant (section 7) ;
   - `keep` avec une durée, produit `required` : les pièces au-delà de la
     durée sont une perte (motif `expired`), voir 6.5 ;
   - `keep` sans durée, ou produit `optional` : rien.
4. **Expiration des réserves** : toute réserve Delight d'un jour métier
   inférieur ou égal au jour compté, non vendue, expire (décision 6). Un jour
   sans comptage n'empêche donc pas l'expiration au comptage suivant.

**Pertes de règle (choix de l'agent).** Elles sont déclarées par la RPC
elle-même, sans note exigée, avec le motif fixé par la règle. Le déclarant est
le caissier qui compte. Chemins :

- `discard` et âge : le helper de perte du comptage (famille
  `stock_private.submit_day_waste`) retire de la vitrine et crée la
  déclaration ; un seul retrait, après la remise au réel ;
- expiration de réserve : déclaration `display_waste` créée avec
  `display_withdrawal_applied = true`, sans mouvement de vitrine (la pièce a
  quitté la vitrine au `reserve_transfer`) ; la table de réserve porte la
  quantité expirée.

La réponse rend, **seulement après l'envoi**, par produit : les pièces
manquantes (écart positif) et les pertes de règle. Aucune autre quantité
(décisions 2 et 3).

### 6.5 Âge en vitrine

**(choix de l'agent)** Pour un produit `keep` `required` avec une durée, les
pièces en trop sont : reste compté − somme des entrées (`production_in`,
`stock_in`) des dernières `display_max_age_hours` heures, si ce nombre est
positif. On suppose que les plus anciennes partent d'abord. Le calcul ne vaut
que pour la vitrine : aucun lot ni date au stock général (ADR-004). Pour les
cheesecakes et l'Opera, c'est le caissier qui déclare (réponse de Mamat) : pas
de calcul automatique.

### 6.6 Remarques sur les pièces manquantes

Pour chaque produit dont l'écart est positif, une remarque est due : un motif
de l'enum `waste_reason` et une note d'au moins 3 caractères (décision 2). Une
RPC neuve (« remarques du comptage ») :

- droit `display.count`, session PIN, clé d'idempotence obligatoire ;
- verrouille l'en-tête du comptage (`FOR UPDATE`) ;
- accepte une remarque par produit dû, une seule fois (une remarque donnée ne
  change plus) ;
- crée pour chaque produit une déclaration `display_waste` de la quantité
  manquante, avec `display_withdrawal_applied = true` : la remise au réel a
  déjà retiré ces pièces.

Le comptage est **complet** quand chaque produit dû a sa remarque. Entre
l'envoi et les remarques, la lecture du comptage (famille
`get_display_day_closing`) rend à un détenteur de `display.count` la liste des
produits qui attendent une remarque et leur nombre de pièces manquantes, déjà
montré à l'envoi. Un autre caissier peut finir les remarques. Un écart négatif
(pièces en plus) n'exige rien : le `count_adjustment` le trace.

### 6.7 Correction par le propriétaire

La famille `correct_display_day_count` reçoit une nouvelle version réservée au
propriétaire (famille `is_business_owner`) et passe au back-office
(décision 4). **(choix de l'agent)** Elle prend un nouveau reste R' par
produit, à la place du reste compté R, avec un motif de correction. Elle ne
modifie, ne rejette ni ne crée **aucune déclaration de perte** : les
déclarations du comptage restent dans la file de l'ADR-041, et le
back-office les montre à côté de la correction pour que le propriétaire les
approuve ou les rejette en connaissance de cause. Les mouvements découlent du
**solde de vitrine voulu après correction**, avec d = R' − R :

| Règle | Vitrine voulue | Mouvements |
|---|---|---|
| `keep` | solde actuel + d | `count_adjustment` de d |
| `discard` | inchangée (0 après le comptage) | aucun : la correction déplace seulement des pièces entre « manquantes » et « jetées », toutes deux déjà déclarées |
| `freeze` | inchangée | `count_adjustment` de +d, puis `freeze` de −d ; effet nul sur la vitrine |
| `delight_reserve` | inchangée | `count_adjustment` de +d, puis `reserve_transfer` de −d ; la réserve change de +d. Une baisse ne prend que sur la part non vendue de la réserve ; sinon `reserve_already_used` |

Convention de signe : dans `display_movements`, une entrée en vitrine est
positive et une sortie négative. Au comptage, `freeze` et `reserve_transfer`
sont donc négatifs ; en correction, d < 0 donne un `freeze` ou un
`reserve_transfer` positif (la pièce revient en vitrine). Aucun mouvement n'est
modifié (journal append-only). La révision garde R, R', l'écart recalculé et le
motif.

Le rejet d'une perte déjà retirée de la vitrine ne la restitue pas (comportement
actuel de la famille `reject_stock_declaration`). Ce cas est hors périmètre :
si des pièces existent encore, le propriétaire les remet par l'ajustement de
vitrine.

Un comptage reste unique ; la correction ajoute une révision, comme
aujourd'hui.

### 6.8 Déclarant et approbateur

L'ADR-041 ne change pas : le déclarant ne peut pas approuver. Si le
propriétaire compte lui-même, ses pertes de ce soir-là attendent un autre
approbateur ; il n'en existe pas aujourd'hui, elles restent donc en attente.
C'est un effet connu, pas une exception. La file des déclarations grossit d'une
ligne par produit perdu et par soir (ADR, « Conséquences »).

## 7. Réserve Delight

**(choix de l'agent)** Une table neuve `display_delight_reserve` : une ligne
par jour métier de vente et par produit (`business_day`, `product_id`,
`quantity_in`, `quantity_sold`, `quantity_expired`, `source_closing_id`),
`UNIQUE (business_day, product_id)`, écrite par les RPC seulement (RLS, aucun
droit direct). Chaque geste laisse une trace dans `display_movements`
(`reserve_transfer` à l'entrée ; `reference_type 'delight_reserve'` pour la
vente et l'expiration).

- Le comptage du jour D crée la réserve du jour D+1.
- Le combo Delight vendu le jour D prend sur la réserve du jour D.
- Le comptage expire les réserves non vendues (6.4, point 4).

Une RPC neuve de lecture (« disponibilité Delight ») rend, pour le jour métier
courant, les produits de la réserve avec un seul booléen `available`, sans
quantité ; droit : celui de vendre. Elle ignore les paniers en cours et les
autres terminaux : un refus au paiement reste possible, c'est attendu.

## 8. Clôture

La famille `close_shift` reçoit une nouvelle version, avec une garde en plus
des gardes de l'ADR-043, placée **après** le retour idempotent d'un shift déjà
fermé et avant toute écriture.

- **Dernier shift** : aucune autre ligne `pos_sessions` en `status = 'open'`,
  tous terminaux, `terminal_id` NULL compris.
- **Garde** : si c'est le dernier shift, qu'au moins un produit de vitrine est
  `required`, et que le comptage du jour métier (6.1) n'existe pas ou n'est pas
  complet (6.6), la clôture est refusée avec `display_count_required`.
- Un shift rouvert par la famille `undo_shift_close` se referme avec le
  comptage déjà envoyé ; s'il est incomplet, les remarques restent dues.

**Risque nommé.** Un shift oublié ouvert sur un autre terminal (aucune clôture
automatique, ADR-043) retire la garde au vrai dernier shift. Avant
d'activer la garde, on vérifie en lecture seule qu'aucune session ancienne
n'est restée ouverte. Le back-office montre déjà les shifts ouverts.

**Interrupteur (choix de l'agent).** La garde ne joue que si
`business_config.display_count_blocks_close` est vrai (défaut faux). Le même
interrupteur choisit l'ancien ou le nouveau comptage (6.2). Le propriétaire
l'allume au back-office (L3), par le geste d'activation et d'amorçage, quand
la caisse et les tablettes à jour sont installées.

## 9. Aucune quantité à la caisse

- Une nouvelle version de `get_operational_products` ne rend la quantité de
  vitrine qu'à qui peut voir le stock (famille `can_view_stock`), et rend
  `is_sellable` vrai pour tout produit de vitrine.
- Le domaine (`isSellable` et ses appelants, contrôle de vente hors ligne et
  instantanés hors ligne) juge un produit de vitrine toujours vendable, sans
  lire de quantité ni retomber sur le stock général.
- La lecture directe de `display_stock` et `display_movements` exige le droit
  de voir le stock. L1 vérifie les politiques en place au moment du lot et en
  ajoute une restrictive si un caissier peut encore lire ces tables.
- Les erreurs de vente, de perte et de retour en cuisine ne portent aucune
  quantité (section 3 et masquage existant).
- La caisse retire tout affichage de quantité de vitrine : écran stock (lignes,
  cartes, compteurs), choix d'une variante, choix d'un combo. Dans le combo
  Delight, chaque option dit « Available » ou « Sold out ». Les autres options
  de combo n'ont plus d'étiquette de stock. L'interface reste en anglais.

## 10. Compatibilité avec la caisse installée

Les caisses LAN et les tablettes ne changent pas le jour où la base change.
**(choix de l'agent)** Par famille, l'ancienne version devient un relais, sur
le précédent des relais `close_shift` et `get_operational_products` déjà
publiés :

| Famille | Ancienne version | Devient |
|---|---|---|
| `close_shift` | courante | relais vers la nouvelle, même contrat ; la garde ne joue qu'interrupteur allumé |
| `submit_display_day_closing` | courante | garde son contrat ancien (reste et perte saisis) tant que l'interrupteur est éteint ; refusée avec `pos_update_required` une fois allumé (6.2) |
| `add_display_stock` | courante | relais vers la nouvelle (refus `display_fed_by_production`) |
| `waste_display_stock` | courante | relais vers la nouvelle (sans refus de quantité) |
| `return_display_to_kitchen` | courante | relais vers la nouvelle (sans refus de quantité) |
| `record_production`, `record_batch_production` | courantes | inchangées : le versement en vitrine se fait dans leur helper interne commun, remplacé en place (fonction non publiée) |
| annulation de production | courante | relais vers la nouvelle (retrait de la vitrine) ; le back-office, publié à part, peut appeler l'ancienne un moment |
| `get_operational_products` | courante et relais existant | gardent leur contrat (quantités comprises) jusqu'au retrait |
| `adjust_display_stock` | courante | relais vers la nouvelle, donc réservée au propriétaire |
| `correct_display_day_count` | courante | relais vers la nouvelle, donc réservée au propriétaire |

Le retrait des relais est une migration à part, après l'installation vérifiée
de toutes les caisses et tablettes (preuve : SHA du bundle chargé). Jusque-là,
une caisse ancienne montre encore des quantités : c'est la limite de la
transition.

## 11. Droits

| Geste | Avant | Après |
|---|---|---|
| Mise en vitrine | `display.manage` | inchangé, produits `manual` seulement |
| Déclarer une perte de vitrine | `display.manage` | inchangé, sans refus de quantité |
| Retour en cuisine | `display.manage` | inchangé, sans refus de quantité |
| Comptage, remarques | `display.count` | inchangé |
| Ajuster la vitrine | `display.manage` | propriétaire seulement (décision 4) |
| Corriger un comptage | auteur ou propriétaire | propriétaire seulement (décision 4) |
| Allumer l'interrupteur, régler les produits | — | propriétaire, au back-office |

Chaque migration qui crée ou remplace une fonction applique la règle des
grants (`REVOKE` de `PUBLIC` et `anon`, grant explicite). Chaque écriture
d'audit passe `user_profiles.id` en `actor_id`.

## 12. Lots

| Lot | Contenu | Rôles | Preuves |
|---|---|---|---|
| L1 Base | Sections 2 à 11 côté base, types régénérés | `db-engineer` | pgTAP : production et annulation ; vente seule sous zéro ; combo Delight sur la réserve, refus réserve vide, rejeu hors ligne accepté avec trace ; void/refund vers la réserve ; comptage incomplet refusé ; aucune quantité avant l'envoi ; sorties de règle ; pas de double retrait ; expiration de réserve, y compris après un jour sans comptage ; remarques idempotentes ; correction par différence ; garde de clôture (dernier shift, autre shift ouvert, interrupteur éteint, shift rouvert, retour idempotent) ; relais ; droits ; grants. |
| L2 Caisse | Écran de comptage aveugle, puis écarts et remarques ; refus de clôture expliqué ; retrait des quantités ; domaine `isSellable` ; combo Delight « Available / Sold out », absent hors ligne ; EF `process-payment` ; contrôle hors ligne et `offlineReplay.ts` relus pour le nouveau code | `pos-specialist`, `edge-functions-engineer` | Tests vitest ciblés ; parcours navigateur sur dev. |
| L3 Back-office | Réglages produit, drapeau combo Delight, interrupteur ; revue du comptage (écarts, remarques, pertes de règle, réserve, manques de rejeu) ; correction propriétaire ; geste d'amorçage | `backoffice-specialist` | Suite BO complète ; parcours navigateur. |
| L4 Contrôles | Contrôle Q1 hors dépôt : il lit les réglages au lieu de ses listes | agent principal | Exécution en lecture seule sur la production. |
| L5 Retrait | Retrait des relais de la section 10 | `db-engineer` | Après preuve d'installation de toutes les caisses et tablettes. |

L1, L2 et l'EF partent ensemble en production. L'interrupteur reste éteint
jusqu'à l'installation vérifiée ; l'amorçage (6.2) se fait le soir de
l'activation. Revue indépendante (`pattern-guardian`) sur chaque lot.

## 13. Hors périmètre

- Le stock général, ses lots et ses dates (ADR-004).
- Le sort comptable des pièces congelées (ADR-058, « Choix de méthode »).
- La transformation des croissants congelés en version amande : c'est une
  production comme une autre.
