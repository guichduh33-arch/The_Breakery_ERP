# ADR-055 — Contrôles antifraude : second acteur, plafonds et gestes réservés

Date : 2026-12-05

Statut : décision de Mamat du 2026-12-05 (les douze règles ci-dessous,
proposées par l'agent et validées telles quelles). La section « Choix de
méthode » porte des choix techniques de l'agent, pris dans le mandat : ils ne
sont pas des décisions de Mamat. La règle 8 est remplacée par ADR-056
(exemption du propriétaire) ; les autres règles restent en vigueur.

## Contexte

L'audit antifraude du 2026-12-05 a lu les corps live de la base de
développement : argent de la caisse, argent du back-office, droits et
exposition, traces et ledgers. Il n'a trouvé aucun détournement possible sans
trace. Il a trouvé des gestes qu'une seule personne peut faire de bout en bout,
ou dont la trace n'est relue par personne :

- à la caisse, un prix tenu par le client et un paiement sur une session déjà
  close restent acceptés au rejeu hors ligne, sur la seule déclaration du
  poste ;
- les points et l'avoir d'un client se dépensent sans preuve de sa présence ;
- au back-office, une dépense sous le premier seuil s'approuve sans second
  acteur pour tous les rôles, et un ADMIN peut retirer toutes les étapes d'un
  seuil ;
- une écriture manuelle, un dépôt bancaire depuis un coffre, le passage en
  perte d'une créance B2B, l'annulation d'une commande B2B livrée ou le
  paiement d'un fournisseur se font par une seule personne ;
- un MANAGER peut verrouiller pour toujours une période ou un exercice ;
- une perte en vitrine refusée n'est pas rendue au stock, et une perte de
  production n'a pas de plafond ;
- un ADMIN peut créer un approbateur ou changer son PIN, puis agir sous son
  identité.

Les gestes techniques sans règle métier (droits directs de la base, session de
l'appelant à la caisse) sont traités par les lots antifraude 1 à 3 et ne
relèvent pas de cet ADR.

## Décision

1. **Prix forcé au rejeu hors ligne.** Le prix tenu par la caisse reste entre
   −20 % et +20 % du prix serveur. Un rapport « prix forcés » montre les
   écarts.
2. **Paiement rejoué sur une session close.** Refusé quand la session est
   close depuis plus de 24 heures.
3. **Points et avoir du client à la caisse.** Au-dessus de 50 000 IDR par
   vente, un PIN manager est exigé.
4. **Dépense sans approbateur.** La dépense approuvée sans étape (sous le
   premier seuil, aujourd'hui 100 000 IDR) est réservée au SUPER_ADMIN. Pour
   les autres rôles, une dépense exige au moins un approbateur.
5. **Seuils de dépense.** Un ADMIN ne peut pas retirer toutes les étapes
   d'approbation d'un seuil.
6. **Second profil au-dessus de 1 000 000 IDR** pour une écriture comptable
   manuelle, un dépôt bancaire depuis le coffre ou la caisse, et le passage en
   perte d'une créance B2B.
7. **Annulation d'une commande B2B déjà livrée** : SUPER_ADMIN seulement.
8. **Paiement fournisseur** : la personne qui paie n'est pas celle qui a créé
   le bon de commande.
9. **Verrouillage définitif d'une période ou d'un exercice** : SUPER_ADMIN
   seulement.
10. **Perte en vitrine refusée** : la quantité est rendue au stock de vitrine.
11. **Perte de production** : au-delà de 20 % de la quantité produite, la
    perte doit être approuvée.
12. **Identités des approbateurs** : créer un MANAGER ou un ADMIN, ou changer
    le PIN d'un approbateur, est réservé au SUPER_ADMIN.

## Choix de méthode

- **Le serveur décide.** Chaque règle est appliquée dans la RPC concernée,
  jamais seulement à l'écran. Un refus lève une erreur nommée que la caisse ou
  le back-office traduit en message anglais.
- **Second profil.** « Un second profil » signifie un PIN manager vérifié
  côté serveur, d'un profil distinct de l'appelant, avec verrouillage. Le
  second profil est l'acteur d'approbation tracé dans `audit_logs`.
- **Seuils fixes.** Les montants (20 %, 24 heures, 50 000 IDR, 1 000 000 IDR,
  20 %) sont des constantes de cette décision. Les rendre réglables demande un
  nouvel ADR.
- **Découpage.** Les règles se livrent en lots par domaine (caisse, dépenses,
  comptabilité et B2B, stock, identités) ; chaque règle garde sa preuve.

## Conséquences

- Un manager seul ne peut plus solder un gros mouvement d'argent : il lui faut
  un collègue ou le propriétaire.
- Un rejeu hors ligne très tardif (plus de 24 heures après la clôture) est
  refusé, puis mis en quarantaine selon ADR-018 : il se régularise à la main.
- Le propriétaire garde seul les gestes définitifs (verrouillage, annulation
  d'une livraison, création d'approbateurs).

## Bilan factuel

Aucune règle n'est livrée à la date de la décision.

- **Règles 4 et 5** (lot antifraude 4, dépenses) : migration
  `20261205000007_antifraud_lot4_depenses.sql`, appliquée sur la base dev le
  2026-12-05, prouvée par `supabase/tests/antifraud_lot4_depenses.test.sql`
  (12/12 sur dev). Pas encore en production à cette date.
- **Règles 7, 8 (dans sa forme ADR-056) et 9** (lot antifraude 4, comptabilité
  et B2B) : migration `20261205000008_antifraud_lot4_compta_b2b.sql`, appliquée
  sur la base dev le 2026-12-05, prouvée par
  `supabase/tests/antifraud_lot4_compta_b2b.test.sql` (14/14 sur dev). Pas
  encore en production à cette date.
- **Règle 6** (lot antifraude 4, second profil) : migration
  `20261205000009_antifraud_lot4_second_profil.sql`, appliquée sur la base dev
  le 2026-12-05, prouvée par `supabase/tests/antifraud_lot4_second_profil.test.sql`
  (22/22 sur dev). Le second profil doit porter la même permission que le
  geste. Le PIN de l'appelant est vérifié avant celui du second profil. L'écriture manuelle de l'écran passe par une nouvelle porte ; le moteur
  interne d'écriture, appelé par le rapprochement bancaire et l'import du
  journal de caisse, n'est plus ouvert à l'application et ces deux flux ne
  demandent pas de second profil. Pas encore en production à cette date.
