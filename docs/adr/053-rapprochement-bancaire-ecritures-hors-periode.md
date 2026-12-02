# ADR-053 — Rapprochement bancaire avec des écritures datées hors période

Date : 2026-12-02

Statut : décision de Mamat du 2026-12-02. La section « Choix de méthode »
porte des choix techniques de l'agent, pris dans le mandat : ils ne sont pas
des décisions de Mamat.

## Contexte

Le rapprochement bancaire relie chaque ligne d'un relevé à une ou plusieurs
écritures du compte banque au grand livre. Jusqu'ici, une écriture n'était
proposée et acceptée que si sa date tombait dans la période du relevé, ou si
elle restait en transit d'un rapprochement précédent **finalisé**.

Relevé du 2026-12-02, en lecture seule sur la production : trois relevés du
compte 1113 sont en brouillon (octobre, 1er au 25 novembre, 26 au 30
novembre) ; aucun n'est finalisé. Des écritures attendent hors de leur
période, par exemple :

- une ligne de banque du 4 octobre (−2 980 000) dont le paiement fournisseur
  est daté du 4 novembre au grand livre ;
- une ligne de banque du 12 octobre (+1 000 000) dont le règlement B2B est daté
  du 23 novembre ;
- des lignes de banque du 29 novembre face à des règlements B2B datés
  d'octobre.

Aucun de ces liens n'était possible : le premier relevé n'a pas de
prédécesseur finalisé, et une écriture datée après la période n'était jamais
proposée.

## Décision

1. **Une ligne de relevé peut être reliée à une écriture du compte banque datée
   hors de la période du relevé**, avant comme après.

## Choix de méthode

- **Liste.** La liste du grand livre d'un brouillon offre une fenêtre de dates
  autour de la période (période seule par défaut, puis ± 7, ± 31 ou ± 92
  jours ; le serveur accepte jusqu'à 366). Une écriture déjà reliée au relevé
  reste visible quelle que soit la fenêtre. Une écriture hors période porte la
  mention « Outside period ».
- **Lien.** Le serveur accepte toute écriture effective et libre du compte,
  quelle que soit sa date. Les autres contrôles ne changent pas : même compte,
  totaux exacts, une écriture n'est reliée qu'une fois.
- **Frais et arrondi.** Les écritures du compte banque citées pour un frais ou
  un arrondi suivent la même règle. L'écriture créée par le rapprochement reste
  datée dans la période du relevé.
- **Finalisation.** L'équation des soldes intègre l'écart de date :
  - ouverture : banque = grand livre avant la période − transit reporté
    + écritures datées de la période ou après, déjà reliées à un relevé
    antérieur (elles sont déjà passées en banque) ;
  - clôture : grand livre − banque = transit − écritures datées après la
    période mais reliées à ce relevé ou à un relevé antérieur.
  Une écriture datée au plus tard à la fin de la période mais reliée à un relevé
  **ultérieur** est encore en transit à cette date : la finalisation la reporte
  d'office, avec le motif « Matched in the … reconciliation ». L'ordre de
  finalisation ne change pas : un relevé ne se finalise qu'après ses
  prédécesseurs.
- **Intégrité.** L'empreinte figée à la finalisation couvre aussi les écritures
  datées après la période et reliées au relevé : une modification ultérieure de
  l'une d'elles est signalée comme un changement de source.
- **Versions.** Familles `bank_reconciliation_detail`, `bank_reconciliation_match`,
  `bank_reconciliation_finalize` et `bank_reconciliation_post` : une nouvelle
  version chacune, les précédentes retirées (règle de versionnement
  d'`AGENTS.md`).

## Conséquences

- Une écriture passée en retard ou en avance se rapproche sans être ressaisie
  ni redatée.
- Un relevé finalisé peut porter des écritures datées hors de sa période ; son
  instantané les marque `outside_period`.
- Les lignes de suggestion automatique (même date, même montant) ne changent
  pas : elles restent limitées à la période.

## Bilan factuel

Relevé du 2026-12-02, sur la base de développement seulement. Migrations
`20261202000001_bank_reconciliation_outside_period.sql` et
`20261202000002_bank_reconciliation_post_v8_rounding_2000.sql` appliquées en
dev. Test pgTAP `bank_reconciliation_outside_period.test.sql` exécuté sur dev
dans une transaction annulée : 26 sur 26. Rien n'est publié en production à
cette date.

Relevé du 2026-12-02, de 12 h 10 à 13 h 40 (UTC+8), en production. Code
fusionné par la PR #813 (`cd0051ef`), pgTAP vert sur ce SHA. Partie additive
appliquée : les nouvelles fonctions ont le même `md5` et les mêmes droits qu'en
dev. Back-office `cd0051ef` publié ; le bundle servi appelle les nouvelles
versions et plus les anciennes. `bank_reconciliation_detail_v2`,
`bank_reconciliation_match_v2` et `bank_reconciliation_finalize_v3` retirées
ensuite. Aucun lien hors période fait en production. Preuves datées :
`docs/runbooks/etat-environnements.md`.
