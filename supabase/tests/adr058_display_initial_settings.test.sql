-- ADR-058, lot L1a — état initial des réglages de vitrine (spécification
-- 058x section 2), posé par `20261207000002_adr058_display_initial_settings.sql`.
-- Vérifie les produits présents sur la base dev V3 au 2026-12-07 ; un nom de
-- la spécification absent du catalogue dev (Sausage Roll, Croffle, Passion
-- Fruit Cheesecake) n'est pas compté. Lecture seule, transaction annulée.
BEGIN;
SELECT plan(10);

CREATE TEMP TABLE _s AS
SELECT p.name, c.name AS cat, p.display_day_end_rule::text AS r, p.display_max_age_hours AS h,
       p.display_feed::text AS f, p.display_count_mode::text AS m
  FROM products p LEFT JOIN categories c ON c.id = p.category_id
 WHERE p.deleted_at IS NULL;

SELECT is((SELECT count(*)::int FROM _s WHERE name IN ('Baguette 280gr','Pizza Slice')
            AND r='discard' AND h IS NULL AND f='production' AND m='required'), 2,
  'I1 jetés le premier soir : Baguette 280gr, Pizza Slice');
SELECT is((SELECT count(*)::int FROM _s WHERE name IN ('Croissant','Chocolatine','Mini Croissant','Mini Chocolatine','Brown Bread')
            AND r='freeze' AND f='production'), 5,
  'I2 congelés par nom');
SELECT ok(NOT EXISTS (SELECT 1 FROM _s WHERE cat='Sourdough Breads' AND r<>'freeze')
      AND EXISTS (SELECT 1 FROM _s WHERE cat='Sourdough Breads'),
  'I3 pains au levain congelés par catégorie');
SELECT is((SELECT count(*)::int FROM _s WHERE r='delight_reserve'
            AND name IN ('Croissant Nutella','Cruffin','Croissant Almond','Chocolatine Almond','Mini Almond Croissant',
                         'mini choco almond','Danish Raisin','New york Roll Caramel','New york Roll Chocolat',
                         'New york Roll pistaccio','New York Roll Plain','New york Roll Strawberry')), 12,
  'I4 réserve Delight : les douze noms présents');
SELECT ok(NOT EXISTS (SELECT 1 FROM _s WHERE r='delight_reserve'
                       AND name NOT IN ('Croissant Nutella','Cruffin','Croissant Almond','Chocolatine Almond','Mini Almond Croissant',
                                        'mini choco almond','Danish Raisin','Croffle','New york Roll Caramel','New york Roll Chocolat',
                                        'New york Roll pistaccio','New York Roll Plain','New york Roll Strawberry')),
  'I5 aucune autre réserve Delight (pâte et boîte New York Roll exclues)');
SELECT is((SELECT count(*)::int FROM _s WHERE name IN ('Lemon cheesecake','Strawberry Cheesecake','Opera')
            AND r='keep' AND h=72 AND f='manual' AND m='optional'), 3,
  'I6 cheesecakes et Opera : 72 h, manuel, facultatif (le nom l''emporte sur la catégorie)');
SELECT ok(NOT EXISTS (SELECT 1 FROM _s WHERE cat IN ('Panini','Individual Pastries')
                       AND name NOT IN ('Lemon cheesecake','Passion Fruit Cheesecake','Strawberry Cheesecake','Opera')
                       AND NOT (r='keep' AND h=78 AND f='production')),
  'I7 panini et pâtisseries individuelles : 78 h');
SELECT is((SELECT count(*)::int FROM _s WHERE name IN ('Croque-Monsieur','Meat Quiche','Vegetarian Quiche')
            AND r='keep' AND h=78), 3,
  'I8 croque-monsieur et quiches : 78 h');
SELECT ok(NOT EXISTS (SELECT 1 FROM _s WHERE name ~* '\mbuns?\M' AND m<>'excluded')
      AND NOT EXISTS (SELECT 1 FROM _s WHERE m='excluded' AND name !~* '\mbuns?\M'),
  'I9 seuls les buns sont exclus du comptage');
SELECT ok(NOT EXISTS (SELECT 1 FROM _s WHERE m='excluded' AND (r<>'keep' OR h IS NOT NULL)),
  'I10 les buns gardent la règle par défaut');

SELECT * FROM finish();
ROLLBACK;
