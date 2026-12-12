# ADR-069 — Une perte dit si elle est automatique ou saisie par le personnel

Date : 2026-12-12

Statut : décision de Mamat du 2026-12-12, prise en conversation (« option A »).
Complète l'[ADR-068](068-comptage-sans-perte-automatique-sauf-reserve-delight.md)
sans en changer la décision.

## Contexte

Relevé du 2026-12-12, en lecture seule sur la production V3 :

- Le comptage du 11 décembre a laissé quatre pertes en attente : Mini Almond
  Croissant, mini choco almond, Croque-Monsieur et Opera. Les deux premières
  viennent seules du comptage (réserve Delight expirée). Les deux autres ont été
  saisies par l'équipe dans la journée.
- Rien ne distinguait ces deux cas dans la revue des déclarations ni dans le
  rapport des pertes. Une perte automatique portait le nom de l'employé qui
  avait fait le comptage, comme s'il l'avait saisie.
- Le 10 décembre, l'équipe avait déclaré à la main des restes Delight que le
  comptage avait aussi déclarés. Mamat a rejeté les doublons sans pouvoir les
  reconnaître autrement qu'au motif et à l'heure.
- Mamat : « Il faut permettre de différencier les waste automatiser des waste
  enregistrer par les staffs. » Entre deux options présentées, Mamat a choisi
  l'option A : une étiquette seulement ; une perte automatique reste soumise à
  la revue du propriétaire.

## Décision

1. **Chaque déclaration de perte porte son origine** : saisie par le personnel,
   ou automatique. Une perte automatique dit ce qui l'a produite.
2. **Les écrans de revue et de rapport montrent l'origine.** Une perte
   automatique ne s'affiche pas comme une saisie de l'employé qui a fait le
   comptage.
3. **Le rapport des pertes distingue la part automatique** et permet de ne voir
   que les pertes automatiques ou que celles du personnel.
4. **Une perte automatique n'est pas approuvée automatiquement.** Elle attend la
   revue du propriétaire, comme toute autre déclaration.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- Enum Postgres `stock_declaration_source` (`staff`, `delight_reserve_expiry`,
  `closing_rule`) et colonne `stock_declarations.source`, non nulle, `staff` par
  défaut : toute écriture existante qui ne la renseigne pas reste une saisie du
  personnel.
- Rattrapage de l'historique : `delight_reserve_expiry` quand le journal d'audit
  de la déclaration le dit ; `closing_rule` pour une déclaration rattachée à un
  comptage enregistré en version 3, d'avant l'ADR-068 (pertes « jeté le soir »
  et « durée maximale »).
- Comptage du soir : famille `submit_display_day_closing`, v5, qui écrit
  l'origine de l'expiration Delight. La v4 devient un relais vers la v5 : la
  caisse l'appelle encore et n'a pas besoin d'être reconstruite. La requête
  enregistrée garde la version 4, pour qu'un rejeu avec la même clé reste
  reconnu.
- Rapport des pertes : famille `get_wastage_report`, v6, qui rend l'origine de
  chaque ligne et le total des pertes automatiques. La v5 est supprimée.
- Page Contrôles du propriétaire : famille `controls_daily`, v2. La ligne des
  pertes par employé ne compte que les saisies du personnel ; une ligne distincte
  regroupe les pertes automatiques du jour. De même, les déclarations en
  attente par employé ne comptent que le personnel, et une ligne distincte
  regroupe les pertes automatiques en attente. Les alertes « sans motif » et
  « motif vague » ne visent que le personnel. La v1 est supprimée.
- Rapport des pertes : une ligne sans déclaration montre « Batch expiry » pour
  une péremption de lot, « Other » pour une annulation de commande.
- La revue des déclarations lit déjà toutes les colonnes de la déclaration :
  sa RPC n'a pas changé.

## Historique

Les déclarations existantes reçoivent leur origine par le rattrapage ci-dessus.
Aucune déclaration n'est approuvée, rejetée ni recalculée.

## Réversibilité

Gestes de retour, dans une nouvelle migration :

1. remettre le back-office sur `get_wastage_report_v5` et `controls_daily_v1`,
   recréées depuis les corps d'avant cette décision
   (`pg_get_functiondef` relevé avant le déploiement, ou les migrations qui les
   ont créées) ;
2. remettre la v4 du comptage à son corps d'avant cette décision, puis supprimer
   la v5 ;
3. supprimer `get_wastage_report_v6` et `controls_daily_v2` ;
4. supprimer la colonne `stock_declarations.source`, puis l'enum.

L'origine rattrapée est perdue au geste 4.
