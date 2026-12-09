# ADR-066 — L'ardoise du personnel se règle par retenue sur salaire

Date : 2026-12-09

Statut : décision de Mamat du 2026-12-09, prise en conversation.

## Contexte

Relevé du 2026-12-09, en lecture seule sur la production V3 : la fiche client
« Mamat » porte 40 ardoises ouvertes (ventes différées, `outstanding_at`
renseigné), du 2026-11-01 au 2026-12-09, pour 5 146 000 IDR : 36 en
`pending_payment` et 4 commandes de tablette restées en `draft`. Toutes sont
déjà en comptabilité depuis la vente : DR 1131 créance clients / CR 4100 ventes
et 2110 PB1, mouvements de stock compris.

Ce sont les consommations de Mamat, payées en déduisant la somme de sa paie.
Le système ne savait solder une ardoise que par un encaissement réel (espèces,
terminal de carte, QRIS, virement). Aucun geste ne reliait une ardoise à la paie,
et la paie elle-même est une dépense du net versé (DR 6111 / CR banque).

## Décision

1. **Une ardoise d'un membre du personnel se règle par retenue sur salaire.**
   Le jour de la paie, ses commandes sont réglées sans encaissement et passent
   à l'état payé.
2. **Le personnel paie le prix public, taxe PB1 comprise.** La vente déjà
   enregistrée ne change pas : la retenue règle le montant restant dû.
3. **Les commandes de tablette restées en brouillon avec une ardoise ouverte
   se règlent de la même façon** : elles sont déjà vendues et comptabilisées.
4. **Les 40 ardoises de la fiche « Mamat » relevées le 2026-12-09
   appartiennent à Mamat** et se règlent par retenue sur sa paie.

## Choix de méthode

Choix techniques de l'agent, pris dans le mandat ; ils ne sont pas des
décisions de Mamat.

- **Écriture.** La retenue éteint la créance contre la charge de salaire :
  DR 6111 salaires (mapping `PAYROLL_DEDUCTION_EXPENSE`) / CR 1131 créance
  clients (mapping `POS_RECEIVABLE`), type d'écriture `payroll_deduction`. La
  paie continue d'enregistrer le net versé ; la charge de salaire totale est
  le net versé plus la retenue.
- **Aucun encaissement fictif.** Aucune ligne de paiement n'est créée : la
  caisse, les shifts, la ventilation par moyen de paiement et le rapprochement
  bancaire ne bougent pas. Aucun moyen de paiement n'est ajouté à l'enum.
- **Pas de remboursement en espèces.** La famille `refund_order_rpc` refuse déjà
  de rembourser une ardoise dont les paiements n'atteignent pas le total : une
  commande réglée par retenue ne se rembourse donc pas en espèces.
- **Garde-fous.** Famille `settle_outstanding_by_payroll` : droit de l'écriture
  manuelle (`accounting.je.create_manual`), PIN de l'appelant avec
  verrouillage, salarié actif désigné, date de paie ni future ni antérieure aux
  ventes, période fiscale ouverte, idempotence par clé, trace dans
  `audit_logs`. Au-dessus de 1 000 000 IDR, un second profil approuve, avec le
  même seuil et la même mécanique que l'[ADR-055](055-controles-antifraude-second-acteur-et-plafonds.md)
  règle 6 : convertir une créance en charge est un geste du même risque
  qu'une écriture manuelle.
- **Traçabilité.** Tables `payroll_deductions` (une retenue : client, salarié,
  date de paie, total, écriture, auteur, approbateur) et
  `payroll_deduction_orders` (une commande au plus une fois). Lecture seule
  pour les rôles comptables ; aucune écriture directe.
- **Écran.** Onglet « Payroll deduction » de la fiche client du back-office,
  visible avec le droit de l'écriture manuelle : ardoises ouvertes à cocher,
  salarié, date de paie, note, PIN, et historique des retenues avec leur
  écriture. La caisse ne propose pas ce règlement.
- **Le client n'est pas lié au salarié.** Le salarié se désigne à chaque
  retenue ; le PIN, le second profil et la trace tiennent lieu de contrôle.

## Historique

- Migrations `20261209000030_adr066_payroll_deduction.sql` et
  `20261209000031_adr066_payroll_pin_policies.sql`, appliquées sur la base
  dev le 2026-12-09, prouvée par `supabase/tests/payroll_deduction.test.sql`
  (27/27 sur dev le 2026-12-09).
- Les deux migrations ont été appliquées sur la production V3 le 2026-12-09
  vers 19 h UTC (2026-12-10 à Makassar), après la fusion de la PR #850.
  Vérifié aussitôt en lecture : les deux
  tables existent et portent la policy PIN restrictive. Les deux fonctions sont
  fermées à `anon` et à PUBLIC. Le mapping pointe sur 6111 et la contrainte
  `reference_type` accepte `payroll_deduction`. Aucune retenue enregistrée à
  cette date.
