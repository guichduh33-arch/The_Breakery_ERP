-- pgtap:exclusive
-- (écrit des lignes partagées : promotions actives, shift ouvert du compte seed ; à lancer seul)
--
-- ADR-059 — un produit fait à la demande avec un croissant de la vitrine
-- (le Croffle) n'est pas un produit de vitrine : sa vente, seule ou dans un
-- combo Delight, retire un croissant de la vitrine par sa recette, jamais de
-- la réserve Delight.
--
-- Le Croffle n'existe pas sur la base dev : la fixture crée un croissant de
-- vitrine et un « croffle » hors vitrine (sans suivi de stock, déstocké par
-- recette : Croissant ×1), comme sur la production V3 relevée le 2026-12-07.
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Promotions désactivées dans
-- la transaction. Transaction annulée.
BEGIN;
SELECT plan(9);
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);
UPDATE promotions SET is_active=false WHERE is_active;

CREATE TEMP TABLE _c AS
SELECT gen_random_uuid() AS croissant, gen_random_uuid() AS croffle, gen_random_uuid() AS del,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM user_profiles WHERE auth_user_id='00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       NULL::uuid AS sess, NULL::uuid AS o1, NULL::uuid AS o2;
INSERT INTO pos_sessions (opened_by, opening_cash, status)
SELECT prof, 0, 'open' FROM _c
 WHERE NOT EXISTS (SELECT 1 FROM pos_sessions WHERE status='open' AND opened_by=_c.prof);
UPDATE _c SET sess=(SELECT id FROM pos_sessions WHERE status='open' AND opened_by=_c.prof ORDER BY opened_at DESC LIMIT 1);

INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, deduct_stock, is_display_item, display_feed, display_day_end_rule)
SELECT croissant, 'A59-CRS-'||left(croissant::text,8), 'adr059 croissant', cat, 20000, 100, 'pcs', 1, 'finished',
       true, true, true, true, 'production', 'freeze' FROM _c;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, deduct_stock, is_display_item)
SELECT croffle, 'A59-CRF-'||left(croffle::text,8), 'adr059 croffle', cat, 30000, 0, 'pcs', 1, 'finished',
       true, false, true, false FROM _c;
INSERT INTO recipes (product_id, material_id, quantity, unit) SELECT croffle, croissant, 1, 'pcs' FROM _c;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, is_display_item, combo_base_price, is_delight_combo)
SELECT del, 'A59-DEL-'||left(del::text,8), 'adr059 delight combo', cat, 0, 0, 'pcs', 0, 'combo', true, false, false, 40000, true FROM _c;
WITH g AS (
  INSERT INTO combo_groups (combo_product_id, name, group_type, is_required, min_select, max_select, sort_order)
  SELECT del, 'Piece', 'single', true, 1, 1, 0 FROM _c RETURNING id)
INSERT INTO combo_group_options (group_id, component_product_id, surcharge, is_default, sort_order)
SELECT g.id, (SELECT croffle FROM _c), 0, true, 0 FROM g;
UPDATE display_stock SET quantity=10 WHERE product_id=(SELECT croissant FROM _c);

CREATE FUNCTION pg_temp.croissants() RETURNS numeric LANGUAGE sql AS $f$
  SELECT quantity FROM display_stock WHERE product_id=(SELECT croissant FROM _c)
$f$;
CREATE FUNCTION pg_temp.pay(p_items jsonb, p_price numeric) RETURNS uuid LANGUAGE sql AS $f$
  SELECT (complete_order_with_payment_v33(
    p_session_id := (SELECT sess FROM _c), p_order_type := 'take_out', p_items := p_items,
    p_payment := jsonb_build_object('method','cash','amount',p_price,'cash_received',p_price,'change_given',0))->>'order_id')::uuid
$f$;

-- ── Hors vitrine, hors réserve ─────────────────────────────────────────────
SELECT ok(NOT (get_delight_reserve_availability_v1()->'products' @> jsonb_build_array(jsonb_build_object('product_id', (SELECT croffle FROM _c)))),
  'C1 le croffle n''est pas dans la disponibilité Delight');
SELECT is(_delight_sale_source_v1((SELECT del FROM _c), (SELECT croffle FROM _c)), 'display',
  'C2 dans un combo Delight, le croffle se vend sur la vitrine');

-- ── Vente seule ────────────────────────────────────────────────────────────
UPDATE _c SET o1=pg_temp.pay(jsonb_build_array(jsonb_build_object('product_id', (SELECT croffle FROM _c), 'quantity', 1,
  'unit_price', 30000, 'modifiers', '[]'::jsonb)), 30000);
SELECT is((SELECT status::text FROM orders WHERE id=(SELECT o1 FROM _c)), 'paid', 'C3 le croffle seul est encaissé');
SELECT is(pg_temp.croissants(), 9::numeric, 'C4 le croffle seul retire un croissant de la vitrine');
SELECT is((SELECT count(*)::int FROM display_movements WHERE product_id=(SELECT croffle FROM _c)), 0,
  'C5 le croffle n''a aucun mouvement de vitrine propre');

-- ── Dans un combo Delight ──────────────────────────────────────────────────
UPDATE _c SET o2=pg_temp.pay(jsonb_build_array(jsonb_build_object('product_id', (SELECT del FROM _c), 'quantity', 1,
  'unit_price', 40000, 'modifiers', '[]'::jsonb,
  'combo_components', jsonb_build_array(jsonb_build_object('product_id', (SELECT croffle FROM _c), 'quantity', 1)))), 40000);
SELECT is((SELECT status::text FROM orders WHERE id=(SELECT o2 FROM _c)), 'paid', 'C6 le combo Delight avec croffle est encaissé');
SELECT is(pg_temp.croissants(), 8::numeric, 'C7 le croffle du combo retire un croissant de la vitrine');
SELECT is((SELECT count(*)::int FROM display_delight_reserve WHERE product_id IN ((SELECT croffle FROM _c), (SELECT croissant FROM _c))), 0,
  'C8 aucune réserve Delight touchée');

-- ── Catalogue ──────────────────────────────────────────────────────────────
SELECT ok(NOT EXISTS (SELECT 1 FROM products WHERE deleted_at IS NULL AND lower(btrim(name))='croffle' AND is_display_item),
  'C9 aucun Croffle actif n''est un produit de vitrine');

SELECT * FROM finish();
ROLLBACK;
