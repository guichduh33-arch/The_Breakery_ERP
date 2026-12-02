# ADR-054 — Écart d'arrondi bancaire jusqu'à 2 000 IDR

Date : 2026-12-02

Statut : décision de Mamat du 2026-12-02. Remplace la décision 2 d'ADR-051 ;
les décisions 1 et 3 d'ADR-051 restent en vigueur. La section « Choix de
méthode » porte des choix techniques de l'agent, pris dans le mandat : ils ne
sont pas des décisions de Mamat.

## Contexte

ADR-051 (décision 2) soldait au rapprochement, comme un arrondi, un écart de
**moins d'un rupiah** entre la banque et le grand livre, sur le compte 4960
« Rounding differences ». Les écarts réels du rapprochement dépassent ce seuil.

## Décision

1. **L'écart d'arrondi accepté au rapprochement bancaire passe à 2 000 IDR.**
   Il reste porté sur le compte 4960.

## Choix de méthode

- **Borne incluse** : un écart de 2 000 IDR exactement est un arrondi ;
  2 000,01 ne l'est plus. Lecture de « jusqu'à 2 000 IDR ».
- **Sens.** L'arrondi reste accepté dans les deux sens (la banque paie un peu
  plus ou un peu moins), toujours entre des mouvements de même sens.
- **Frais ou arrondi.** Un écart de 2 000 IDR au plus, dans le sens d'un frais
  (la banque a reçu moins ou payé plus), peut être l'un ou l'autre. L'écran du
  rapprochement propose alors les deux boutons : l'opérateur choisit. Au-delà
  de 2 000 IDR, seul le frais est proposé.
- **Versions.** Nouvelle version de la famille `bank_reconciliation_post`,
  livrée avec ADR-053 ; la précédente est retirée.

## Conséquences

- Le solde du compte 4960 n'est plus « de l'ordre de quelques rupiah » : il
  peut atteindre quelques milliers de rupiah par relevé.
- Un petit frais bancaire peut être passé par erreur en arrondi ; le choix
  reste visible dans l'écriture (compte 4960 au lieu du compte de frais).

## Bilan factuel

Relevé du 2026-12-02, sur la base de développement seulement. Migration
`20261202000002_bank_reconciliation_post_v8_rounding_2000.sql` appliquée en
dev. Test pgTAP `bank_reconciliation_outside_period.test.sql` (section
arrondi) exécuté sur dev : un écart de 2 000 IDR passe sur 4960, un écart de
2 000,01 est refusé. Rien n'est publié en production à cette date.

Relevé du 2026-12-02, de 12 h 10 à 13 h 40 (UTC+8), en production.
`bank_reconciliation_post_v8` appliquée avec le même `md5` et les mêmes droits
qu'en dev, back-office `cd0051ef` publié, `bank_reconciliation_post_v7`
retirée ensuite. Aucun arrondi passé en production. Preuves datées :
`docs/runbooks/etat-environnements.md`.
