# ADR-060 — La page Contrôles du propriétaire

Date : 2026-12-08

Statut : décision de Mamat du 2026-12-08, prise en conversation.

## Contexte

Depuis le 2026-12-07, une tâche planifiée sur le PC de Mamat lance chaque
matin des requêtes de contrôle en lecture seule sur la production V3, et
écrit un rapport hors dépôt. Les contrôles quotidiens portent sur la vitrine
(Q1), les pertes (Q2), les transactions de caisse (Q3), les clôtures (Q4),
les comportements suspects (Q5), le B2B (Q6), la banque (Q7) et les espèces
(Q8). Les contrôles du lundi portent sur les achats (H1, H2), les inventaires
(H3), les marges (H4), la comptabilité (H5) et les tendances par employé (H6).

Les seuils ont été réglés le 2026-12-08 sur 30 jours de production. Mais
la tâche tourne seulement quand le PC est allumé, et le rapport vit hors de
l'application.

## Décision

1. Le back-office a une page « Contrôles ». Seul le propriétaire (rôle
   SUPER_ADMIN) la voit. Les contrôles surveillent aussi les managers (usage
   du PIN manager, actions validées par leur propre auteur) : un manager ne
   voit pas les alertes qui le concernent.
2. La page calcule les alertes en direct, à l'ouverture, pour le jour
   choisi (la veille par défaut), ou pour les 7 jours qui finissent ce jour-là
   pour les contrôles hebdomadaires. Aucune photo des alertes n'est gardée.
3. Chaque alerte a un niveau : à examiner aujourd'hui, à surveiller, ou
   action du propriétaire.
4. Le propriétaire peut marquer une alerte « déjà expliquée » avec une note,
   pour ce jour seulement ou de façon permanente. Une alerte expliquée reste
   visible, rangée à part, avec sa note.
5. Les contrôles ne changent rien aux données. Ils lisent seulement.

## Choix de méthode (agent)

- Les contrôles deviennent des fonctions de la base, réservées au
  SUPER_ADMIN, qui reprennent les requêtes de la tâche planifiée et leurs
  seuils du 2026-12-08. Changer un seuil = une nouvelle migration.
- Une alerte porte une clé stable (contrôle, type, sujet). La note « déjà
  expliquée » se rattache à cette clé.
- Livraison en deux lots. Lot 1 : Q2 à Q8, H1 à H6, notes, page. Lot 2 : Q1
  vitrine, qui doit lire les règles de fin de journée dans le catalogue
  (ADR-058, ADR-059) au lieu d'une liste de noms de produits.
- La tâche planifiée locale reste active jusqu'à ce que la page soit vérifiée
  en production. Mamat décide ensuite de l'arrêter.
