-- Production saisie après le comptage de vitrine (migration
-- 20261210000002_production_feed_after_display_count) : stock général
-- seulement, la vitrine ne bouge pas, une trace d'audit le dit.
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001) via les claims JWT.
-- Transaction annulée.
BEGIN;
\ir helpers/production_candidate.sql
SELECT plan(12);
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);

CREATE TEMP TABLE _p AS
SELECT gen_random_uuid() AS fed, gen_random_uuid() AS late, gen_random_uuid() AS flour,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM sections WHERE deleted_at IS NULL LIMIT 1) AS sec,
       (SELECT id FROM user_profiles WHERE auth_user_id='00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       NULL::uuid AS p1, NULL::uuid AS p2, NULL::uuid AS p3, NULL::uuid AS c_today;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock, is_display_item)
SELECT x, 'PFA-'||left(x::text,8), 'pfa '||left(x::text,8), cat, 1000, 'pcs', true, true, 0, true
  FROM _p, unnest(ARRAY[fed, late]) x;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock)
SELECT flour, 'PFA-FLR-'||left(flour::text,8), 'pfa flour', cat, 0, 'g', true, false, 10000 FROM _p;
INSERT INTO recipes (product_id, material_id, quantity, unit, is_active)
SELECT x, flour, 50, 'g', true FROM _p, unnest(ARRAY[fed, late]) x;

SELECT ok(NOT EXISTS (SELECT 1 FROM display_day_closings WHERE business_day >= current_date - 1),
  'C0 précondition : ni hier ni aujourd''hui ne sont comptés');

-- ── Jour non compté : comportement inchangé ────────────────────────────────
UPDATE _p SET p1=(record_production_v12(p_product_id:=fed, p_quantity_produced:=3, p_section_id:=sec)->>'production_id')::uuid;
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT fed FROM _p)), 3::numeric,
  'C1 jour non compté : la production alimente la vitrine');

-- ── Jour de production déclaré déjà compté (saisie le lendemain) ──────────
-- Seule la veille est comptée. Production faite sur un produit encore manuel
-- (aucun versement), puis datée de la veille et passée en alimentation par la
-- production : le helper appelé seul ne verse pas.
INSERT INTO display_day_closings (business_day, revision, recorded_by, idempotency_key, request)
SELECT current_date - 1, 1, prof, gen_random_uuid(), '{}'::jsonb FROM _p;
UPDATE products SET display_feed='manual' WHERE id=(SELECT late FROM _p);
DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption;
UPDATE _p SET p3=(record_production_v12(p_product_id:=late, p_quantity_produced:=2, p_section_id:=sec)->>'production_id')::uuid;
UPDATE production_records SET production_date = now() - interval '1 day' WHERE id=(SELECT p3 FROM _p);
UPDATE products SET display_feed='production' WHERE id=(SELECT late FROM _p);
SELECT is(stock_private.feed_display_from_production_v1((SELECT p3 FROM _p), (SELECT prof FROM _p)), 0::numeric,
  'C10 jour de production déjà compté : rien n''est versé');
SELECT ok(NOT EXISTS (SELECT 1 FROM display_movements WHERE reference_id=(SELECT p3 FROM _p)),
  'C11 jour de production déjà compté : aucun mouvement de vitrine');

-- ── Jour compté : stock général seulement ──────────────────────────────────
INSERT INTO display_day_closings (business_day, revision, recorded_by, idempotency_key, request)
SELECT current_date, 1, prof, gen_random_uuid(), '{}'::jsonb FROM _p;
UPDATE _p SET c_today=(SELECT id FROM display_day_closings WHERE business_day=current_date);
DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption;
UPDATE _p SET p2=(record_production_v12(p_product_id:=fed, p_quantity_produced:=5, p_section_id:=sec)->>'production_id')::uuid;
SELECT isnt((SELECT p2 FROM _p), NULL, 'C2 la production après comptage réussit');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT fed FROM _p)), 3::numeric,
  'C3 jour compté : la vitrine ne bouge pas');
SELECT is((SELECT count(*)::int FROM display_movements WHERE reference_id=(SELECT p2 FROM _p)), 0,
  'C4 jour compté : aucun mouvement de vitrine');
SELECT is((SELECT current_stock FROM products WHERE id=(SELECT fed FROM _p)), 8::numeric,
  'C5 jour compté : le stock général reçoit la production (3 + 5)');
SELECT ok(EXISTS (SELECT 1 FROM audit_logs
                   WHERE action='display.production_feed_skipped' AND entity_id=(SELECT p2 FROM _p)
                     AND metadata->>'reason'='display_day_already_counted'
                     AND (metadata->>'closing_id')::uuid=(SELECT c_today FROM _p)
                     AND (payload->>'quantity')::numeric=5
                     AND actor_id=(SELECT prof FROM _p)),
  'C6 une trace d''audit nomme le comptage et la quantité non versée');

SELECT lives_ok(format($q$SELECT revert_production_v6(%L::uuid, 'pfa pgtap revert')$q$, (SELECT p2 FROM _p)),
  'C7 annulation de la production non versée');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT fed FROM _p)), 3::numeric,
  'C8 l''annulation ne retire rien de la vitrine');
SELECT is((SELECT current_stock FROM products WHERE id=(SELECT fed FROM _p)), 3::numeric,
  'C9 l''annulation retire la production du stock général');

SELECT * FROM finish();
ROLLBACK;
