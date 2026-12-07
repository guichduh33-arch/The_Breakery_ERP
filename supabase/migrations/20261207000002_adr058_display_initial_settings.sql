-- ADR-058, lot L1a, spécification 058x section 2 « État initial » —
-- pose des réglages de vitrine du catalogue au 2026-12-07 (décision 5).
--
-- Par nom EXACT (ou nom de catégorie exact), produits non supprimés seulement.
-- Un nom absent est ignoré. Une notice donne, par règle, le nombre de produits
-- touchés. Les « cinq New York Roll » sont nommés tels qu'au catalogue
-- (casse comprise) ; la pâte (`New York Roll Dough`) et l'emballage
-- (`Box New York Roll`) n'en sont pas.
--
-- Relevé dev du 2026-12-07 : `Sausage Roll`, `Croffle` et
-- `Passion Fruit Cheesecake` n'existent pas sur la base dev ; la notice le
-- montre. Avant l'exécution en production, relever les noms en lecture seule
-- sur la production V3 (spécification, section 2).
--
-- Les réglages n'ont d'effet que si `is_display_item` est vrai : cette
-- migration ne change pas ce drapeau.

DO $mig$
DECLARE
  v_n int;
BEGIN
  -- Jeté le premier soir.
  UPDATE public.products
     SET display_day_end_rule = 'discard', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL
     AND name IN ('Sausage Roll', 'Baguette 280gr', 'Pizza Slice');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: discard = % product(s)', v_n;

  -- Congelé.
  UPDATE public.products p
     SET display_day_end_rule = 'freeze', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE p.deleted_at IS NULL
     AND (p.name IN ('Croissant', 'Chocolatine', 'Mini Croissant', 'Mini Chocolatine', 'Brown Bread')
          OR p.category_id IN (SELECT c.id FROM public.categories c WHERE c.name = 'Sourdough Breads'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: freeze = % product(s)', v_n;

  -- Réserve Delight du lendemain.
  UPDATE public.products
     SET display_day_end_rule = 'delight_reserve', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL
     AND name IN ('Croissant Nutella', 'Cruffin', 'Croissant Almond', 'Chocolatine Almond',
                  'Mini Almond Croissant', 'mini choco almond', 'Danish Raisin', 'Croffle',
                  'New york Roll Caramel', 'New york Roll Chocolat', 'New york Roll pistaccio',
                  'New York Roll Plain', 'New york Roll Strawberry');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: delight_reserve = % product(s)', v_n;

  -- Cheesecakes et Opera : 72 h, mise en vitrine manuelle, comptage facultatif.
  UPDATE public.products
     SET display_day_end_rule = 'keep', display_max_age_hours = 72,
         display_feed = 'manual', display_count_mode = 'optional'
   WHERE deleted_at IS NULL
     AND name IN ('Lemon cheesecake', 'Passion Fruit Cheesecake', 'Strawberry Cheesecake', 'Opera');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: keep 72h manual optional = % product(s)', v_n;

  -- Panini, pâtisseries individuelles (hors cheesecakes et Opera, déjà posés),
  -- croque-monsieur et quiches : 78 h.
  UPDATE public.products p
     SET display_day_end_rule = 'keep', display_max_age_hours = 78,
         display_feed = 'production', display_count_mode = 'required'
   WHERE p.deleted_at IS NULL
     AND p.name NOT IN ('Lemon cheesecake', 'Passion Fruit Cheesecake', 'Strawberry Cheesecake', 'Opera')
     AND (p.name IN ('Croque-Monsieur', 'Meat Quiche', 'Vegetarian Quiche')
          OR p.category_id IN (SELECT c.id FROM public.categories c
                                WHERE c.name IN ('Panini', 'Individual Pastries')));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: keep 78h = % product(s)', v_n;

  -- Buns : exclus du comptage, règle et alimentation inchangées.
  UPDATE public.products
     SET display_count_mode = 'excluded'
   WHERE deleted_at IS NULL
     AND name ILIKE '%bun%';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: buns excluded = % product(s)', v_n;
END
$mig$;
