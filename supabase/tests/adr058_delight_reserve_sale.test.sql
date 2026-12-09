-- pgtap:exclusive
-- (écrit des lignes partagées : promotions actives, shift ouvert du compte seed ; à lancer seul)
--
-- ADR-058, lot L1a — vente sur la réserve Delight (spécification 058x
-- sections 5, 7, 10 et 11).
--
-- Un combo `is_delight_combo` prend ses composants de règle `delight_reserve`
-- sur la réserve du jour, pas sur la vitrine ; réserve épuisée : refus P0017
-- (`delight_reserve_exhausted`), sauf au rejeu hors ligne (accepté, manque
-- tracé) ; void/refund rendent à la réserve tant que le jour n'est pas compté.
-- Un combo ordinaire vend le même composant sur la vitrine, même sous zéro.
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Promotions désactivées dans
-- la transaction pour que le prix payé soit le prix de base. Transaction annulée.
BEGIN;
SELECT plan(26);
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);
UPDATE promotions SET is_active=false WHERE is_active;

CREATE TEMP TABLE _d AS
SELECT gen_random_uuid() AS comp, gen_random_uuid() AS del, gen_random_uuid() AS std,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM user_profiles WHERE auth_user_id='00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       NULL::uuid AS sess, NULL::uuid AS o1, NULL::uuid AS o2, NULL::uuid AS o3, gen_random_uuid() AS offline_ref;
INSERT INTO pos_sessions (opened_by, opening_cash, status)
SELECT prof, 0, 'open' FROM _d
 WHERE NOT EXISTS (SELECT 1 FROM pos_sessions WHERE status='open' AND opened_by=_d.prof);
UPDATE _d SET sess=(SELECT id FROM pos_sessions WHERE status='open' AND opened_by=_d.prof ORDER BY opened_at DESC LIMIT 1);
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, is_display_item, display_feed, display_day_end_rule)
SELECT comp, 'A58D-CMP-'||left(comp::text,8), 'adr058 delight piece', cat, 15000, 100, 'pcs', 1, 'finished',
       true, true, true, 'manual', 'delight_reserve' FROM _d;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, is_display_item, combo_base_price, is_delight_combo)
SELECT del, 'A58D-DEL-'||left(del::text,8), 'adr058 delight combo', cat, 0, 0, 'pcs', 0, 'combo', true, false, false, 20000, true FROM _d
UNION ALL
SELECT std, 'A58D-STD-'||left(std::text,8), 'adr058 standard combo', cat, 0, 0, 'pcs', 0, 'combo', true, false, false, 25000, false FROM _d;
WITH g AS (
  INSERT INTO combo_groups (combo_product_id, name, group_type, is_required, min_select, max_select, sort_order)
  SELECT del, 'Piece', 'single', true, 1, 1, 0 FROM _d UNION ALL
  SELECT std, 'Piece', 'single', true, 1, 1, 0 FROM _d
  RETURNING id)
INSERT INTO combo_group_options (group_id, component_product_id, surcharge, is_default, sort_order)
SELECT g.id, (SELECT comp FROM _d), 0, true, 0 FROM g;
UPDATE display_stock SET quantity=0 WHERE product_id=(SELECT comp FROM _d);
INSERT INTO display_delight_reserve (business_day, product_id, quantity_in) SELECT current_date, comp, 2 FROM _d;

CREATE FUNCTION pg_temp.sell(p_combo uuid, p_price numeric) RETURNS uuid LANGUAGE sql AS $f$
  SELECT (complete_order_with_payment_v33(
    p_session_id := (SELECT sess FROM _d), p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p_combo, 'quantity', 1,
      'unit_price', p_price, 'modifiers', '[]'::jsonb,
      'combo_components', jsonb_build_array(jsonb_build_object('product_id', (SELECT comp FROM _d), 'quantity', 1)))),
    p_payment := jsonb_build_object('method','cash','amount',p_price,'cash_received',p_price,'change_given',0))->>'order_id')::uuid
$f$;
CREATE FUNCTION pg_temp.reserve_sold() RETURNS numeric LANGUAGE sql AS $f$
  SELECT quantity_sold FROM display_delight_reserve WHERE business_day=current_date AND product_id=(SELECT comp FROM _d)
$f$;
CREATE FUNCTION pg_temp.available() RETURNS boolean LANGUAGE sql AS $f$
  SELECT (e->>'available')::boolean FROM jsonb_array_elements(get_delight_reserve_availability_v1()->'products') e
   WHERE (e->>'product_id')::uuid=(SELECT comp FROM _d)
$f$;

-- ── Source et disponibilité ────────────────────────────────────────────────
SELECT is(_delight_sale_source_v1((SELECT del FROM _d), (SELECT comp FROM _d)), 'delight_reserve', 'R1 combo Delight + pièce de réserve -> réserve');
SELECT is(_delight_sale_source_v1((SELECT std FROM _d), (SELECT comp FROM _d)), 'display', 'R2 combo ordinaire -> vitrine');
SELECT is(_delight_sale_source_v1((SELECT del FROM _d), (SELECT std FROM _d)), 'display', 'R3 composant hors règle Delight -> vitrine');
SELECT is(pg_temp.available(), true, 'R4 disponibilité : la réserve du jour a des pièces');
SELECT ok(NOT (get_delight_reserve_availability_v1()::text ~ '"quantity'), 'R5 la disponibilité ne livre aucune quantité');

-- ── Vente sur la réserve ───────────────────────────────────────────────────
UPDATE _d SET o1=pg_temp.sell(del, 20000);
SELECT is((SELECT status::text FROM orders WHERE id=(SELECT o1 FROM _d)), 'paid', 'R6 la vente Delight est encaissée malgré une vitrine à 0');
SELECT is(pg_temp.reserve_sold(), 1::numeric, 'R7 la réserve compte la pièce vendue');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT comp FROM _d)), 0::numeric, 'R8 la vitrine ne bouge pas');
SELECT is((SELECT sum(quantity) FROM display_movements WHERE reference_type='delight_reserve'
            AND reference_id=(SELECT o1 FROM _d) AND movement_type='sale'), -1::numeric, 'R9 trace de vente sur la réserve');
UPDATE _d SET o2=pg_temp.sell(del, 20000);
SELECT is(pg_temp.reserve_sold(), 2::numeric, 'R10 deuxième pièce vendue sur la réserve');
SELECT is(pg_temp.available(), false, 'R11 réserve vide : indisponible');
SELECT throws_ok($q$SELECT pg_temp.sell((SELECT del FROM _d), 20000)$q$, 'P0017', 'delight_reserve_exhausted',
  'R12 réserve épuisée : refus P0017 à travers la RPC publiée');
SELECT is(pg_temp.reserve_sold(), 2::numeric, 'R13 le refus ne touche pas la réserve');

-- ── Combo ordinaire : la vitrine, même sous zéro ──────────────────────────
UPDATE _d SET o3=pg_temp.sell(std, 25000);
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT comp FROM _d)), -1::numeric, 'R14 combo ordinaire : vitrine négative, pas de refus');
SELECT is(pg_temp.reserve_sold(), 2::numeric, 'R15 combo ordinaire : la réserve ne bouge pas');

-- ── Rejeu hors ligne ──────────────────────────────────────────────────────
SELECT lives_ok(format($q$SELECT _record_sale_stock_v2(%L::uuid, 1, %L::uuid, %L::uuid, 'POS combo sale (pay existing)',
    p_display_source := 'delight_reserve', p_offline_replay := true)$q$,
  (SELECT comp FROM _d), (SELECT offline_ref FROM _d), (SELECT prof FROM _d)), 'R16 rejeu hors ligne accepté sur réserve vide');
SELECT is((SELECT (payload->>'shortfall')::numeric FROM audit_logs WHERE action='delight_reserve.shortfall'
            AND entity_id=(SELECT offline_ref FROM _d) AND actor_id=(SELECT prof FROM _d)), 1::numeric,
  'R17 le manque est tracé dans audit_logs');
SELECT ok(pg_get_functiondef('stock_private.pay_existing_order_v24'::regproc) LIKE '%p_offline_replay := p_offline_replay%',
  'R18 le paiement de commande existante transmet le drapeau de rejeu');

-- ── Annulation / remboursement ─────────────────────────────────────────────
SELECT ok(pg_get_functiondef('public.void_order_rpc_v15'::regproc) LIKE '%combo display restore%'
      AND pg_get_functiondef('public.refund_order_rpc_v16'::regproc) LIKE '%combo display restore%',
  'R19 void/refund restituent les composants sous le motif reconnu');
SELECT ok(NOT EXISTS (SELECT 1 FROM display_day_closings WHERE business_day >= current_date), 'R20 précondition : jour non compté');
SELECT lives_ok(format($q$SELECT _restore_sale_stock_v1(%L::uuid, 1, %L::uuid, %L::uuid, 'Order voided — combo display restore', 'sale_void', 'orders')$q$,
  (SELECT comp FROM _d), (SELECT o1 FROM _d), (SELECT prof FROM _d)), 'R21 restitution du composant Delight');
SELECT is(pg_temp.reserve_sold(), 1::numeric, 'R22 jour non compté : la pièce revient à la réserve');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT comp FROM _d)), -1::numeric, 'R23 la vitrine ne reçoit pas la pièce de réserve');
INSERT INTO display_day_closings (business_day, revision, recorded_by, idempotency_key, request)
SELECT current_date, 1, prof, gen_random_uuid(), '{}'::jsonb FROM _d;
SELECT _restore_sale_stock_v1((SELECT comp FROM _d), 1, (SELECT o2 FROM _d), (SELECT prof FROM _d),
  'Order refunded — combo display restore', 'sale_void', 'orders');
SELECT ok(pg_temp.reserve_sold() = 1 AND (SELECT quantity FROM display_stock WHERE product_id=(SELECT comp FROM _d)) = -1,
  'R24 jour compté : la pièce de réserve ne revient nulle part');

-- ── Droits ────────────────────────────────────────────────────────────────
SELECT ok(NOT has_table_privilege('authenticated','public.display_delight_reserve','SELECT')
      AND NOT has_table_privilege('anon','public.display_delight_reserve','SELECT'),
  'R25 la réserve n''est pas lisible par les clients');
SELECT ok(has_function_privilege('authenticated','public.get_delight_reserve_availability_v1()','EXECUTE')
      AND NOT has_function_privilege('anon','public.get_delight_reserve_availability_v1()','EXECUTE')
      AND NOT has_function_privilege('authenticated','public._delight_sale_source_v1(uuid,uuid)','EXECUTE')
      AND NOT has_function_privilege('authenticated','public._record_sale_stock_v2(uuid,numeric,uuid,uuid,text,movement_type,text,text,boolean,text,boolean)','EXECUTE'),
  'R26 seule la disponibilité est ouverte aux clients');

SELECT * FROM finish();
ROLLBACK;
