-- pgtap:exclusive
-- (écrit des lignes partagées : promotions actives, shift ouvert du compte seed ; à lancer seul)
--
-- ADR-058, lot L1a — chemins de vente réels sur la réserve Delight et la
-- vitrine (spécification 058x sections 3, 5, 7 et 10), par les RPC publiées :
--   * commande existante payée (famille pay_existing_order) en rejeu hors
--     ligne sur une réserve insuffisante : vente acceptée, la réserve ne
--     perd que ce qu'elle avait, le manque est tracé ;
--   * annulation (famille void_order_rpc) : la commande ne rend à la réserve
--     que ce qu'elle y a pris, le reste revient à la vitrine ;
--   * remboursement (famille refund_order_rpc) d'un combo Delight : retour
--     à la réserve ;
--   * vente différée (famille defer_pos_order, finalisation privée) d'un
--     combo ordinaire : la vitrine passe sous zéro sans refus ;
--   * relais submit_stock_declaration_v3 : perte de vitrine au-delà du solde ;
--   * disponibilité Delight refusée sans le droit pos.sale.create.
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Promotions désactivées dans
-- la transaction. Transaction annulée.
BEGIN;
SELECT plan(20);
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);
UPDATE promotions SET is_active=false WHERE is_active;

CREATE TEMP TABLE _s AS
SELECT gen_random_uuid() AS comp, gen_random_uuid() AS del, gen_random_uuid() AS std,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM user_profiles WHERE auth_user_id='00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       NULL::uuid AS sess, NULL::uuid AS cust, NULL::uuid AS o1, NULL::uuid AS o2, NULL::uuid AS o3;
INSERT INTO pos_sessions (opened_by, opening_cash, status)
SELECT prof, 100000, 'open' FROM _s
 WHERE NOT EXISTS (SELECT 1 FROM pos_sessions WHERE status='open' AND opened_by=_s.prof);
UPDATE _s SET sess=(SELECT id FROM pos_sessions WHERE status='open' AND opened_by=_s.prof ORDER BY opened_at DESC LIMIT 1);
INSERT INTO customers (name, retail_credit_limit) VALUES ('adr058 deferred fixture', 1000000);
UPDATE _s SET cust=(SELECT id FROM customers WHERE name='adr058 deferred fixture' ORDER BY created_at DESC LIMIT 1);
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, is_display_item, display_feed, display_day_end_rule)
SELECT comp, 'A58P-CMP-'||left(comp::text,8), 'adr058 path piece', cat, 15000, 100, 'pcs', 1, 'finished',
       true, true, true, 'manual', 'delight_reserve' FROM _s;
INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, unit, cost_price, product_type,
                      is_active, track_inventory, is_display_item, combo_base_price, is_delight_combo)
SELECT del, 'A58P-DEL-'||left(del::text,8), 'adr058 path delight', cat, 0, 0, 'pcs', 0, 'combo', true, false, false, 20000, true FROM _s
UNION ALL
SELECT std, 'A58P-STD-'||left(std::text,8), 'adr058 path standard', cat, 0, 0, 'pcs', 0, 'combo', true, false, false, 25000, false FROM _s;
WITH g AS (
  INSERT INTO combo_groups (combo_product_id, name, group_type, is_required, min_select, max_select, sort_order)
  SELECT del, 'Piece', 'single', true, 1, 1, 0 FROM _s UNION ALL
  SELECT std, 'Piece', 'single', true, 1, 1, 0 FROM _s
  RETURNING id)
INSERT INTO combo_group_options (group_id, component_product_id, surcharge, is_default, sort_order)
SELECT g.id, (SELECT comp FROM _s), 0, true, 0 FROM g;
UPDATE display_stock SET quantity=0 WHERE product_id=(SELECT comp FROM _s);
INSERT INTO display_delight_reserve (business_day, product_id, quantity_in) SELECT current_date, comp, 1 FROM _s;

CREATE FUNCTION pg_temp.fire(p_combo uuid, p_price numeric, p_qty int) RETURNS uuid LANGUAGE sql AS $f$
  SELECT (fire_counter_order_v15(
    p_client_uuid := gen_random_uuid(), p_session_id := (SELECT sess FROM _s),
    p_items := jsonb_build_array(jsonb_build_object('product_id', p_combo, 'quantity', p_qty,
      'unit_price', p_price, 'modifiers', '[]'::jsonb,
      'combo_components', jsonb_build_array(jsonb_build_object('product_id', (SELECT comp FROM _s), 'quantity', 1)))),
    p_order_type := 'take_out'::order_type)->>'order_id')::uuid
$f$;
CREATE FUNCTION pg_temp.pay(p_order uuid, p_amount numeric, p_replay boolean) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT pay_existing_order_v27(p_order_id := p_order,
    p_payment := jsonb_build_object('method','cash','amount',p_amount,'cash_received',p_amount,'change_given',0),
    p_idempotency_key := gen_random_uuid(), p_offline_replay := p_replay)
$f$;
CREATE FUNCTION pg_temp.reserve_sold() RETURNS numeric LANGUAGE sql AS $f$
  SELECT quantity_sold FROM display_delight_reserve WHERE business_day=current_date AND product_id=(SELECT comp FROM _s)
$f$;
CREATE FUNCTION pg_temp.vitrine() RETURNS numeric LANGUAGE sql AS $f$
  SELECT quantity FROM display_stock WHERE product_id=(SELECT comp FROM _s)
$f$;
CREATE FUNCTION pg_temp.reserve_net(p_order uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT COALESCE(sum(quantity),0) FROM display_movements
   WHERE reference_type='delight_reserve' AND reference_id=p_order AND product_id=(SELECT comp FROM _s)
$f$;

-- ── Commande existante, rejeu hors ligne sur réserve insuffisante ─────────
UPDATE _s SET o1=pg_temp.fire(del, 20000, 2);
SELECT throws_ok(format($q$SELECT pg_temp.pay(%L::uuid, 40000, false)$q$, (SELECT o1 FROM _s)), 'P0017', 'delight_reserve_exhausted',
  'W1 paiement en ligne : réserve de 1 pour 2 pièces, refus P0017');
SELECT lives_ok(format($q$SELECT pg_temp.pay(%L::uuid, 40000, true)$q$, (SELECT o1 FROM _s)),
  'W2 rejeu hors ligne : la vente déjà encaissée est acceptée');
SELECT is((SELECT status::text FROM orders WHERE id=(SELECT o1 FROM _s)), 'paid', 'W3 la commande est payée');
SELECT is(pg_temp.reserve_sold(), 1::numeric, 'W4 la réserve ne perd que la pièce qu''elle avait');
SELECT is(pg_temp.reserve_net((SELECT o1 FROM _s)), -1::numeric, 'W5 le mouvement de réserve porte ce qui a été pris (-1), pas la demande');
SELECT is((SELECT sum((payload->>'shortfall')::numeric) FROM audit_logs WHERE action='delight_reserve.shortfall'
            AND entity_id=(SELECT o1 FROM _s)), 1::numeric, 'W6 le manque (1) est tracé à part');
SELECT is(pg_temp.vitrine(), 0::numeric, 'W7 la vitrine ne bouge pas');

-- ── Annulation réelle : rendre ce que la commande a pris ───────────────────
SELECT lives_ok(format($q$SELECT void_order_rpc_v15(%L::uuid, 'adr058 void fixture', %L::uuid,
    '00000000-0000-0000-0000-000000000001'::uuid, gen_random_uuid(), 'pos', %L::uuid)$q$,
  (SELECT o1 FROM _s), (SELECT prof FROM _s), (SELECT sess FROM _s)), 'V1 annulation par la RPC publiée');
SELECT is(pg_temp.reserve_sold(), 0::numeric, 'V2 la réserve récupère la seule pièce prise');
SELECT is(pg_temp.reserve_net((SELECT o1 FROM _s)), 0::numeric, 'V3 le journal de réserve de la commande est soldé');
SELECT is(pg_temp.vitrine(), 1::numeric, 'V4 la pièce manquante revient à la vitrine');

-- ── Remboursement réel d'un combo Delight ─────────────────────────────────
UPDATE display_delight_reserve SET quantity_in=2 WHERE business_day=current_date AND product_id=(SELECT comp FROM _s);
UPDATE _s SET o2=pg_temp.fire(del, 20000, 1);
SELECT pg_temp.pay((SELECT o2 FROM _s), 20000, false);
SELECT is(pg_temp.reserve_sold(), 1::numeric, 'F1 vente Delight payée sur la réserve');
SELECT lives_ok(format($q$SELECT refund_order_rpc_v16(p_order_id := %L::uuid,
    p_lines := (SELECT jsonb_agg(jsonb_build_object('order_item_id', id, 'qty', quantity)) FROM order_items WHERE order_id=%L::uuid),
    p_tenders := jsonb_build_array(jsonb_build_object('method','cash','amount',20000)),
    p_reason := 'adr058 refund fixture', p_authorized_by := %L::uuid, p_idempotency_key := gen_random_uuid(),
    p_acting_auth_user_id := '00000000-0000-0000-0000-000000000001'::uuid, p_refund_source := 'pos', p_session_id := %L::uuid)$q$,
  (SELECT o2 FROM _s), (SELECT o2 FROM _s), (SELECT prof FROM _s), (SELECT sess FROM _s)),
  'F2 remboursement par la RPC publiée');
SELECT is(pg_temp.reserve_sold(), 0::numeric, 'F3 la pièce remboursée revient à la réserve');
SELECT is(pg_temp.vitrine(), 1::numeric, 'F4 la vitrine ne reçoit rien');

-- ── Vente différée d'un combo ordinaire ───────────────────────────────────
UPDATE _s SET o3=pg_temp.fire(std, 25000, 2);
SELECT lives_ok(format($q$SELECT defer_pos_order_v6(%L::uuid, %L::uuid, %L::uuid, gen_random_uuid())$q$,
  (SELECT o3 FROM _s), (SELECT cust FROM _s), (SELECT sess FROM _s)), 'X1 vente différée par la RPC publiée');
SELECT ok(pg_temp.vitrine() = -1 AND pg_temp.reserve_sold() = 0
      AND (SELECT sum(quantity) FROM display_movements WHERE reference_type='order' AND reference_id=(SELECT o3 FROM _s)) = -2,
  'X2 la finalisation différée vend sur la vitrine, même sous zéro, sans toucher la réserve');

-- ── Relais de déclaration de perte ────────────────────────────────────────
SELECT is((submit_stock_declaration_v3('display_waste', (SELECT comp FROM _s), 4, 'adr058 relay', gen_random_uuid(),
            'expired')->>'display_withdrawal_applied')::boolean, true,
  'Y1 le relais v3 accepte une perte de vitrine au-delà du solde');
SELECT is(pg_temp.vitrine(), -5::numeric, 'Y2 la perte est retirée de la vitrine, sous zéro');

-- ── Disponibilité Delight sans droit de vente ─────────────────────────────
SELECT set_config('request.jwt.claims', json_build_object('sub',gen_random_uuid(),'role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub', (current_setting('request.jwt.claims')::jsonb->>'sub'), true);
SELECT throws_ok('SELECT get_delight_reserve_availability_v1()', 'P0003', 'permission_denied: pos.sale.create',
  'Z1 disponibilité Delight refusée sans pos.sale.create');

SELECT * FROM finish();
ROLLBACK;
