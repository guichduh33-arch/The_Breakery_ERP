# ADR-058 — Comptage de vitrine avant clôture, règles de fin de journée et réserve Delight

Date : 2026-12-07

Statut : décisions de Mamat du 2026-12-07, prises en conversation ; les
décisions 7 et 8 ont été précisées par Mamat le même jour. La section
« Choix de méthode » porte des choix techniques de l'agent, pris dans le
mandat : ils ne sont pas des décisions de Mamat. **Remplace partiellement
l'ADR-004, pour la vitrine seulement** : la décision 5 y instaure une durée
maximale de présence, que l'ADR-004 exclut. L'ADR-004 reste la règle du stock
général. **Remplacé partiellement par l'ADR-059 pour le Croffle**, qui sort
de la vitrine et de la réserve Delight. **Remplacé partiellement par
l'ADR-063** pour la définition du « dernier shift du jour » : celui qui ferme
à 17 h ou plus tard. **Remplacé partiellement par
l'[ADR-067](067-production-saisie-apres-le-comptage-hors-vitrine.md)** le
2026-12-10 : une production saisie sur un jour déjà compté ne va pas en vitrine.
**Remplacé partiellement par
l'[ADR-068](068-comptage-sans-perte-automatique-sauf-reserve-delight.md)** le
2026-12-11 : décision 5, le comptage ne déclare plus de perte pour les lignes
« Jeté le 1er soir » et « Durée maximale ».

## Contexte

Relevé du 2026-12-07, en lecture seule sur la production V3 et sur le code.

- Un comptage de vitrine du soir existe dans la caisse (famille
  `submit_display_day_closing`). Il ne bloque rien : un shift se clôture sans
  lui, et certains jours n'ont aucun comptage.
- La quantité attendue que ce comptage enregistre est souvent fausse. Pour le
  2026-12-06, elle valait −44 pour le Croffle et −23 pour la Mini Chocolatine.
  Elle n'est montrée qu'au propriétaire ; aucun écart n'est montré au caissier,
  et aucune remarque n'est demandée pour un produit manquant.
- La vitrine n'est alimentée que par la mise en vitrine saisie à la caisse. La
  production ne l'alimente pas. La vente d'un produit de vitrine est refusée
  quand la vitrine est vide : sur les 30 jours avant le 2026-12-07, environ 170
  paiements ont échoué pour stock insuffisant.
- Depuis la migration `20261113000001_display_stock_visible_to_staff.sql`, la
  caisse montre le stock de vitrine à tout le personnel : écran stock et choix
  du combo (« 2 left »). Un caissier peut donc recopier l'attendu au lieu de
  compter.
- Toute personne qui a le droit de compter la vitrine peut corriger un
  comptage déjà envoyé (famille `correct_display_day_count`). L'ADR-041
  constate que le recomptage de vitrine s'applique immédiatement, sans trancher
  qui peut le faire.
- Les invendus ont un sort différent selon le produit (congélation,
  combo Morning Delight du lendemain, perte). Rien dans le système ne le sait.
  Le dernier combo Morning Delight passé en caisse date du 2026-11-13.

## Décision

1. **Le dernier shift du jour ne se clôture pas avant le comptage de la
   vitrine.** Seul le shift qui ferme la journée attend le comptage ; les autres
   shifts se clôturent comme avant. Un seul comptage par jour.

2. **Le comptage est à l'aveugle, puis l'écart est montré.** Le caissier compte
   sans voir aucune quantité attendue. Après l'envoi, l'écran lui montre les
   pièces manquantes par produit. Il donne une remarque pour chaque produit
   perdu : un motif de la liste fermée, avec une note. Ensuite seulement, le
   shift peut se clôturer.

3. **La caisse ne montre jamais une quantité de stock de vitrine.** Ni à
   l'écran stock, ni dans les choix d'un combo, ni dans un message d'erreur.
   Les quantités se lisent au back-office. (Demande de Mamat : la caisse ne
   doit pas connaître l'état réel du stock ; ces trois endroits et le
   back-office viennent de la proposition de l'agent, acceptée par Mamat.)

   **La vente d'un produit frais n'est plus bloquée par la vitrine.** Une
   production enregistrée en retard ne doit pas empêcher de vendre ; l'écart
   se voit au comptage du soir. Seule la réserve Delight (décision 6) bloque :
   la caisse y dit « disponible » ou « épuisé », sans chiffre. Mamat avait
   d'abord retenu un blocage sans chiffre pour toute la vitrine ; il l'a
   remplacé le même jour par cette règle, proposée par l'agent.

   **La production enregistrée alimente la vitrine**, sans mise en vitrine
   séparée (proposition de l'agent acceptée avec la règle précédente). Les
   cheesecakes et l'Opera font exception : produits par lot et congelés, ils
   entrent en vitrine au fil des ventes, par la mise en vitrine (décision 8).

4. **Le caissier ne corrige pas la vitrine.** Il fait la mise en vitrine des
   cheesecakes et de l'Opera et déclare des pertes. L'ajustement direct d'une
   quantité et la correction d'un comptage envoyé reviennent au propriétaire.
   Cette règle a été proposée par l'agent avec l'option retenue pour la
   décision 3, et acceptée par Mamat ; elle retire au personnel la correction
   d'un comptage envoyé.

5. **Chaque produit de vitrine a une règle de fin de journée :**

   Les noms sont ceux du catalogue au 2026-12-07 ; Mamat a cité « Cruffin
   Nutella », « choco amande » et « Danish ».

   | Règle | Produits au 2026-12-07 | Le soir du comptage |
   |---|---|---|
   | Jeté le 1er soir | Sausage Roll, Baguette (au catalogue de vitrine : Baguette 280gr, la baguette poolish), Pizza Slice | Le reste est déclaré en perte. |
   | Congelé | Croissant, Chocolatine, Mini Croissant, Mini Chocolatine, les autres pains | Le caissier saisit la quantité mise au congélateur. Ce n'est pas une perte. |
   | Réserve Delight | Croissant Nutella, Cruffin, Croissant Almond, Chocolatine Almond, Mini Almond Croissant, mini choco almond, Danish Raisin, Croffle, New York Roll | Le reste passe dans la réserve Delight du lendemain. |
   | Durée maximale | Panini, quiche, croque monsieur et autres pâtisseries : 78 h. Cheesecakes et Opera : 72 h. | Une pièce qui dépasse sa durée est déclarée en perte. |

   Les croissants, chocolatines, mini croissants et mini chocolatines congelés
   deviennent ensuite des versions amande. La Baguette poolish 280 g est vendue
   ou utilisée pour les sandwichs le jour de sa production.

6. **La réserve Delight ne sert qu'au combo Morning Delight.** Une pièce de la
   réserve ne se vend pas seule. Le combo ne propose que les pièces issues du
   comptage de la veille. Une pièce de la réserve non vendue le lendemain est
   perdue.

7. **La référence du comptage est la quantité enregistrée par la cuisine
   (production)**, pour tous les produits, cheesecakes et Opera compris.

8. **Le comptage du soir des cheesecakes et de l'Opera n'est pas bloquant.**
   Ils sont produits par lot, congelés et sortis en vitrine au fil des ventes.
   Leur comptage n'empêche pas la clôture du dernier shift.

9. **Les buns sont exclus du comptage de la caisse.**

## Ce qui ne change pas

- **Le stock de vitrine reste dissocié du stock général** (spécification
  officielle, section Vitrine).
- **L'ADR-004 reste la règle pour le stock général** : ni date de péremption,
  ni lot, ni premier entré premier sorti. Le suivi d'âge de la décision 5 ne
  vaut que pour la vitrine.
- **Une perte suit l'ADR-041** : elle est déclarée, avec un motif de la liste
  fermée, puis approuvée par le propriétaire.
- **La clôture garde ses autres gardes** (commandes impayées, écart de caisse,
  PIN), décrites par l'ADR-043.

## Choix de méthode

- **Spécification d'exécution exigée.** Le chantier touche la base, la caisse
  et le back-office. Il se conduit avec une spécification
  `docs/specs/058x-comptage-vitrine-et-reserve-delight.md`, rédigée et relue
  avant le code, supprimée à la livraison.
- **La règle de fin de journée et la durée maximale sont des réglages du
  produit**, modifiables au back-office. La liste de la décision 5 est l'état
  initial, pas une liste écrite dans le code.
- **« Dernier shift du jour »** : un shift dont la clôture ne laisse aucun autre
  shift ouvert sur aucun terminal. Un shift rouvert par l'annulation de
  clôture (ADR-043) se clôture de nouveau avec le comptage déjà envoyé pour le
  jour : il n'y a qu'un comptage par jour.
- **Âge en vitrine** : il se mesure seulement dans la vitrine, à partir de
  l'entrée des pièces. Ni lot ni date de péremption ne sont ajoutés au stock
  général. La forme exacte est fixée par la spécification.
- **Référence et comptage non bloquant** : la spécification fixe le calcul de
  la quantité de référence (décision 7) et la place des cheesecakes et de
  l'Opera à l'écran de comptage (décision 8), dans les limites des points
  ouverts ci-dessous.
- **Le combo qui consomme la réserve Delight** est désigné au back-office.
- **Gestes de vitrine seulement** : mise au congélateur, réserve Delight et
  durée maximale ne touchent pas le stock général, conformément à la
  dissociation de la vitrine. Mamat n'a rien décidé sur le sort comptable des
  pièces congelées ; ce choix est de l'agent.
- **Livraison par lots** : base de données, puis caisse, puis back-office, puis
  mise à jour du contrôle quotidien hors dépôt.

## Points ouverts

Les deux points ci-dessous ont été tranchés par Mamat le 2026-12-07, après la
rédaction ; la réponse suit chaque point.

- **« Quantité cuisine » (décision 7).** Lue par l'agent comme la production
  enregistrée à la page Production ; le stock du congélateur serait une autre
  lecture. **Réponse de Mamat : la production enregistrée à la page
  Production.**
- **« Non bloquant » (décision 8).** Mamat n'avait pas dit si les cheesecakes
  et l'Opera restent à l'écran de comptage comme produits facultatifs, ni
  comment leur perte après 72 h est déclarée. **Réponse de Mamat : ils restent
  à l'écran de comptage, et le caissier peut les sauter ; le caissier déclare
  en perte une pièce qui dépasse 72 h.**

## Conséquences

- Un soir sans comptage, le dernier caissier ne peut pas clôturer avant
  d'avoir compté.
- Le caissier perd la vue des quantités de vitrine, donnée par la migration du
  2026-11-13.
- Les pertes de la vitrine deviennent visibles chaque soir, avec une remarque.
  La file des déclarations en attente (ADR-041) grossit en proportion.
- Un comptage déjà envoyé n'est plus modifiable par le caissier.
- Une pièce fraîche peut être vendue avant que sa production soit enregistrée.
  Si la production n'est jamais enregistrée, le comptage du soir et le
  contrôle du lendemain montrent l'écart. La spécification fixe comment la
  vitrine compte une vente faite avant l'enregistrement.
- La vitrine ne remplit plus le rôle de blocage décrit à la section Vitrine de
  la spécification officielle, sauf pour la réserve Delight.

## Réversibilité

Gestes de retour : retirer la garde de la famille `close_shift` par une
nouvelle version, rétablir le blocage de vente des produits frais, rendre la
lecture du stock de vitrine au personnel, rendre au personnel la correction d'un comptage envoyé et l'ajustement de vitrine,
et remettre les produits sur une règle neutre au back-office. Les comptages, les
remarques et les mouvements de vitrine restent tracés ; leur historique reste
lisible. Revenir sur une décision de cet ADR demande un nouvel ADR.
