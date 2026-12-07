-- ADR-058, lot L1a, spécification 058x section 2 « État initial » —
-- pose des réglages de vitrine du catalogue au 2026-12-07 (décision 5).
--
-- Par nom EXACT (ou nom de catégorie exact), produits non supprimés seulement.
-- Un nom absent est ignoré. Une notice donne, par règle, le nombre de produits
-- touchés. Les « cinq New York Roll » sont nommés tels qu'au catalogue
-- (casse comprise) ; la pâte (`New York Roll Dough`) et l'emballage
-- (`Box New York Roll`) n'en sont pas.
--
-- Ordre : les règles par CATÉGORIE passent d'abord, les règles par NOM
-- ensuite ; un produit nommé l'emporte donc sur sa catégorie (cheesecakes et
-- Opera, rangés en pâtisseries individuelles). Les buns (mot `bun` ou `buns`,
-- pas une sous-chaîne) passent en dernier et ne changent que le mode de
-- comptage. Un contrôle final refuse la migration si un même produit est
-- visé par deux listes nommées, ou si un bun exclu figure dans une liste
-- nommée.
--
-- Relevé dev du 2026-12-07 : `Sausage Roll`, `Croffle` et
-- `Passion Fruit Cheesecake` n'existent pas sur la base dev ; la notice le
-- montre. Avant l'exécution en production, relever les noms en lecture seule
-- sur la production V3 (spécification, section 2).
--
-- Les réglages n'ont d'effet que si `is_display_item` est vrai : cette
-- migration ne change pas ce drapeau. Chaque UPDATE est idempotent.

DO $mig$
DECLARE
  v_n        int;
  v_discard  text[] := ARRAY['Sausage Roll', 'Baguette 280gr', 'Pizza Slice'];
  v_freeze   text[] := ARRAY['Croissant', 'Chocolatine', 'Mini Croissant', 'Mini Chocolatine', 'Brown Bread'];
  v_delight  text[] := ARRAY['Croissant Nutella', 'Cruffin', 'Croissant Almond', 'Chocolatine Almond',
                             'Mini Almond Croissant', 'mini choco almond', 'Danish Raisin', 'Croffle',
                             'New york Roll Caramel', 'New york Roll Chocolat', 'New york Roll pistaccio',
                             'New York Roll Plain', 'New york Roll Strawberry'];
  v_keep72   text[] := ARRAY['Lemon cheesecake', 'Passion Fruit Cheesecake', 'Strawberry Cheesecake', 'Opera'];
  v_keep78   text[] := ARRAY['Croque-Monsieur', 'Meat Quiche', 'Vegetarian Quiche'];
  v_named    text[];
  v_dup      text;
BEGIN
  -- ── 1. Par catégorie ─────────────────────────────────────────────────────
  -- Pains au levain : congelés.
  UPDATE public.products p
     SET display_day_end_rule = 'freeze', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE p.deleted_at IS NULL
     AND p.category_id IN (SELECT c.id FROM public.categories c WHERE c.name = 'Sourdough Breads');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: freeze by category = % product(s)', v_n;

  -- Panini et pâtisseries individuelles : 78 h.
  UPDATE public.products p
     SET display_day_end_rule = 'keep', display_max_age_hours = 78,
         display_feed = 'production', display_count_mode = 'required'
   WHERE p.deleted_at IS NULL
     AND p.category_id IN (SELECT c.id FROM public.categories c
                            WHERE c.name IN ('Panini', 'Individual Pastries'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: keep 78h by category = % product(s)', v_n;

  -- ── 2. Par nom (l'emporte sur la catégorie) ───────────────────────────────
  UPDATE public.products
     SET display_day_end_rule = 'discard', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL AND name = ANY (v_discard);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: discard = % product(s)', v_n;

  UPDATE public.products
     SET display_day_end_rule = 'freeze', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL AND name = ANY (v_freeze);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: freeze by name = % product(s)', v_n;

  UPDATE public.products
     SET display_day_end_rule = 'delight_reserve', display_max_age_hours = NULL,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL AND name = ANY (v_delight);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: delight_reserve = % product(s)', v_n;

  -- Cheesecakes et Opera : 72 h, mise en vitrine manuelle, comptage facultatif.
  UPDATE public.products
     SET display_day_end_rule = 'keep', display_max_age_hours = 72,
         display_feed = 'manual', display_count_mode = 'optional'
   WHERE deleted_at IS NULL AND name = ANY (v_keep72);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: keep 72h manual optional = % product(s)', v_n;

  -- Croque-monsieur et quiches : 78 h.
  UPDATE public.products
     SET display_day_end_rule = 'keep', display_max_age_hours = 78,
         display_feed = 'production', display_count_mode = 'required'
   WHERE deleted_at IS NULL AND name = ANY (v_keep78);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: keep 78h by name = % product(s)', v_n;

  -- ── 3. Buns : exclus du comptage, règle et alimentation inchangées ───────
  UPDATE public.products
     SET display_count_mode = 'excluded'
   WHERE deleted_at IS NULL
     AND name ~* '\mbuns?\M';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr058 initial settings: buns excluded = % product(s)', v_n;

  -- ── 4. Contrôle : aucune double désignation ──────────────────────────────
  v_named := v_discard || v_freeze || v_delight || v_keep72 || v_keep78;
  SELECT string_agg(DISTINCT p.name, ', ') INTO v_dup
    FROM public.products p
   WHERE p.deleted_at IS NULL
     AND (SELECT count(*) FROM unnest(v_named) x WHERE x = p.name) > 1;
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION 'adr058 initial settings: product named in two rules: %', v_dup;
  END IF;
  SELECT string_agg(p.name, ', ') INTO v_dup
    FROM public.products p
   WHERE p.deleted_at IS NULL AND p.name ~* '\mbuns?\M' AND p.name = ANY (v_named);
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION 'adr058 initial settings: excluded bun also in a named rule: %', v_dup;
  END IF;
END
$mig$;
