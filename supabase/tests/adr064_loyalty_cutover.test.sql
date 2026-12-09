-- supabase/tests/adr064_loyalty_cutover.test.sql
-- ADR-064 — une commande payée avant la mise en service de la carte à dix
-- points (business_config.loyalty_card_since) ne touche plus aux points quand
-- elle est remboursée ou annulée : ni reprise du gain (la remise à zéro a vidé
-- le solde, la garde P0020 bloquait), ni restitution d'un rachat de l'ancienne
-- règle (100 points à 10 IDR qui vaudraient 3 000 IDR chacun). L'argent rendu
-- et l'équilibre des écritures ne changent pas ; une commande postérieure garde
-- la reprise et la restitution.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK) ; verdict par num_failed().
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(20);
CREATE TEMP TABLE cutover_checks(seq serial, name text, passed boolean);

-- Commande « ancienne règle » payée en espèces : lignes à 50 000, rachat brut
-- (points, montant) posé tel que l'ancienne caisse l'écrivait.
CREATE FUNCTION pg_temp.mk_paid(p_session uuid, p_profile uuid, p_customer uuid, p_product uuid,
  p_qty int, p_points int, p_redemption numeric) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_oid uuid; v_total numeric := 50000 * p_qty - p_redemption;
BEGIN
  INSERT INTO orders (order_number, session_id, served_by, order_type, status, subtotal, tax_amount, total,
                      created_via, customer_id, loyalty_points_redeemed, loyalty_redemption_amount)
    VALUES ('ADR064C-' || left(gen_random_uuid()::text, 8), p_session, p_profile, 'take_out', 'pending_payment',
            50000 * p_qty, 0, v_total, 'pos', p_customer, p_points, p_redemption)
    RETURNING id INTO v_oid;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity, line_total)
    VALUES (v_oid, p_product, 'adr064 cutover', 50000, p_qty, 50000 * p_qty);
  INSERT INTO order_payments (order_id, method, amount) VALUES (v_oid, 'cash', v_total);
  UPDATE orders SET status = 'paid', paid_at = now() WHERE id = v_oid;
  RETURN v_oid;
END $$;

-- JE équilibrée ? porte-t-elle une ligne sur la dette de fidélité ?
CREATE FUNCTION pg_temp.je(p_type text, p_ref uuid, OUT balanced boolean, OUT liability boolean, OUT found boolean)
LANGUAGE sql AS $$
  SELECT COALESCE(sum(jl.debit) = sum(jl.credit), false),
         COALESCE(bool_or(jl.account_id = resolve_mapping_account('LOYALTY_LIABILITY')), false),
         count(DISTINCT je.id) = 1
    FROM journal_entries je JOIN journal_entry_lines jl ON jl.journal_entry_id = je.id
   WHERE je.reference_type = p_type AND je.reference_id = p_ref;
$$;

DO $test$
DECLARE
  v_actor uuid; v_profile uuid; v_shift uuid;
  v_cat uuid := gen_random_uuid(); v_cc uuid := gen_random_uuid();
  v_cust uuid := gen_random_uuid(); v_old uuid := gen_random_uuid();
  p50 uuid := gen_random_uuid();
  v_env jsonb; v_oid uuid; v_item uuid; v_res jsonb; v_msg text; v_je record; v_lt_before int;
BEGIN
  SELECT auth_user_id, id INTO v_actor, v_profile FROM user_profiles
   WHERE deleted_at IS NULL AND is_active AND auth_user_id IS NOT NULL
     AND has_permission(auth_user_id, 'pos.sale.create') AND has_permission(auth_user_id, 'payments.process')
     AND has_permission(auth_user_id, 'pos.sale.refund') AND has_permission(auth_user_id, 'pos.sale.void')
   ORDER BY employee_code LIMIT 1;
  IF v_actor IS NULL THEN RAISE EXCEPTION 'fixture: sale/payment/refund/void actor missing'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_actor)::text, true);
  SELECT id INTO v_shift FROM pos_sessions WHERE opened_by = v_profile AND status = 'open' LIMIT 1;
  IF v_shift IS NULL THEN
    INSERT INTO pos_sessions (opened_by, opening_cash, status) VALUES (v_profile, 0, 'open') RETURNING id INTO v_shift;
  END IF;

  UPDATE business_config SET tax_inclusive = true, tax_rate = 0.1, loyalty_tranche_amount = 50000,
    loyalty_points_per_voucher = 10, loyalty_voucher_value = 30000 WHERE id = 1;
  UPDATE promotions SET is_active = false WHERE is_active;
  INSERT INTO categories (id, name, slug) VALUES (v_cat, 'ADR064 cutover', 'adr064c-' || v_cat);
  INSERT INTO customer_categories (id, name, slug, is_default, loyalty_enabled, points_multiplier, price_modifier_type)
    VALUES (v_cc, 'ADR064 cutover', 'adr064c-cc-' || v_cc, false, true, 1.0, 'retail');
  INSERT INTO customers (id, name, customer_type, category_id, loyalty_points, lifetime_points)
    VALUES (v_cust, 'ADR064 cutover customer', 'retail', v_cc, 0, 0),
           (v_old, 'ADR064 cutover redeemer', 'retail', v_cc, 0, 0);
  INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, track_inventory, is_display_item, product_type, deduct_stock)
    VALUES (p50, 'ADR064C-50-' || p50, 'ADR064C 50000', v_cat, 50000, 0, false, false, 'finished', false);

  INSERT INTO cutover_checks(name, passed) VALUES ('loyalty_card_since is set by the migration chain',
    (SELECT loyalty_card_since IS NOT NULL FROM business_config WHERE id = 1));

  -- ── A. Vente antérieure qui a gagné des points, puis remise à zéro ───────
  -- La carte « démarre » dans une seconde : tout ce qui est payé dans cette
  -- transaction (now()) est antérieur.
  UPDATE business_config SET loyalty_card_since = now() + interval '1 second' WHERE id = 1;
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 3, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 150000, 'cash_received', 150000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  v_oid := (v_env->>'order_id')::uuid;
  -- Remise à zéro (ADR-064 décision 5) : le solde gagné disparaît.
  UPDATE customers SET loyalty_points = 0 WHERE id = v_cust;
  SELECT id INTO STRICT v_item FROM order_items WHERE order_id = v_oid;
  v_res := refund_order_rpc_v16(p_order_id := v_oid,
    p_lines := jsonb_build_array(jsonb_build_object('order_item_id', v_item, 'qty', 3)),
    p_tenders := jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 150000)),
    p_reason := 'ADR064 cutover refund', p_authorized_by := v_profile, p_idempotency_key := gen_random_uuid(),
    p_acting_auth_user_id := v_actor, p_refund_source := 'pos', p_session_id := v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover order had earned 3 points', (v_env->>'loyalty_points_earned')::int = 3);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover full refund succeeds after the reset (no P0020), money unchanged',
    (v_res->>'total_refunded')::numeric = 150000 AND (v_res->>'pts_deducted')::int = 0 AND (v_res->>'pts_restored')::int = 0);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover refund: no point movement (balance 0, lifetime kept, no refund ledger row)',
    (SELECT loyalty_points = 0 AND lifetime_points = 3 FROM customers WHERE id = v_cust)
    AND NOT EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = v_oid AND transaction_type = 'refund'));
  -- La JE de remboursement est un trigger différé : vérifiée après SET CONSTRAINTS.
  PERFORM set_config('adr064c.refund_earned', v_res->>'refund_id', true);

  -- Annulation d'une vente antérieure qui a gagné des points.
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 100000, 'cash_received', 100000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  v_oid := (v_env->>'order_id')::uuid;
  UPDATE customers SET loyalty_points = 0 WHERE id = v_cust;
  v_res := void_order_rpc_v15(v_oid, 'ADR064 cutover void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover void succeeds after the reset, money unchanged',
    (v_res->>'total_refunded')::numeric = 100000 AND (SELECT status = 'voided' FROM orders WHERE id = v_oid));
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover void: no point movement',
    (SELECT loyalty_points = 0 FROM customers WHERE id = v_cust)
    AND NOT EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = v_oid AND transaction_type = 'refund'));
  SELECT * INTO v_je FROM pg_temp.je('sale_void', v_oid);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover void JE balanced', v_je.found AND v_je.balanced AND NOT v_je.liability);

  -- ── B. Commande antérieure avec 100 points rachetés (ancienne règle) ─────
  UPDATE customers SET loyalty_points = 7 WHERE id = v_old;
  v_oid := pg_temp.mk_paid(v_shift, v_profile, v_old, p50, 2, 100, 1000);
  SELECT id INTO STRICT v_item FROM order_items WHERE order_id = v_oid;
  v_res := refund_order_rpc_v16(p_order_id := v_oid,
    p_lines := jsonb_build_array(jsonb_build_object('order_item_id', v_item, 'qty', 2)),
    p_tenders := jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 99000)),
    p_reason := 'ADR064 cutover redeemed refund', p_authorized_by := v_profile, p_idempotency_key := gen_random_uuid(),
    p_acting_auth_user_id := v_actor, p_refund_source := 'pos', p_session_id := v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover redeemed order: refund gives back the paid 99 000, restores 0 point',
    (v_res->>'total_refunded')::numeric = 99000 AND (v_res->>'pts_restored')::int = 0
    AND (SELECT loyalty_points = 7 FROM customers WHERE id = v_old));
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover redeemed refund row: points and amount restored are 0',
    (SELECT loyalty_points_restored = 0 AND loyalty_redemption_restored_amount = 0
       FROM refunds WHERE id = (v_res->>'refund_id')::uuid)
    AND NOT EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = v_oid));
  PERFORM set_config('adr064c.refund_redeemed', v_res->>'refund_id', true);

  v_oid := pg_temp.mk_paid(v_shift, v_profile, v_old, p50, 1, 100, 1000);
  v_res := void_order_rpc_v15(v_oid, 'ADR064 cutover redeemed void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover redeemed void restores 0 point, refunds the paid 49 000',
    (v_res->>'total_refunded')::numeric = 49000 AND (SELECT loyalty_points = 7 FROM customers WHERE id = v_old)
    AND NOT EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = v_oid));
  SELECT * INTO v_je FROM pg_temp.je('sale_void', v_oid);
  INSERT INTO cutover_checks(name, passed) VALUES ('pre-cutover redeemed void JE balanced and does not re-credit the liability',
    v_je.found AND v_je.balanced AND NOT v_je.liability);

  -- ── C. Commandes postérieures : comportement inchangé ────────────────────
  UPDATE business_config SET loyalty_card_since = now() - interval '1 day' WHERE id = 1;
  v_oid := pg_temp.mk_paid(v_shift, v_profile, v_old, p50, 1, 100, 1000);
  v_res := void_order_rpc_v15(v_oid, 'ADR064 post-cutover redeemed void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('post-cutover redeemed void still restores the 100 points',
    (SELECT loyalty_points = 107 FROM customers WHERE id = v_old)
    AND EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = v_oid AND transaction_type = 'refund' AND points = 100));
  SELECT * INTO v_je FROM pg_temp.je('sale_void', v_oid);
  INSERT INTO cutover_checks(name, passed) VALUES ('post-cutover redeemed void JE re-credits the liability and stays balanced',
    v_je.found AND v_je.balanced AND v_je.liability);

  v_oid := pg_temp.mk_paid(v_shift, v_profile, v_old, p50, 2, 100, 1000);
  SELECT id INTO STRICT v_item FROM order_items WHERE order_id = v_oid;
  v_res := refund_order_rpc_v16(p_order_id := v_oid,
    p_lines := jsonb_build_array(jsonb_build_object('order_item_id', v_item, 'qty', 2)),
    p_tenders := jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 99000)),
    p_reason := 'ADR064 post-cutover redeemed refund', p_authorized_by := v_profile, p_idempotency_key := gen_random_uuid(),
    p_acting_auth_user_id := v_actor, p_refund_source := 'pos', p_session_id := v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('post-cutover redeemed refund still restores 100 points and 1 000 on the books',
    (v_res->>'pts_restored')::int = 100 AND (v_res->>'total_refunded')::numeric = 99000
    AND (SELECT loyalty_redemption_restored_amount = 1000 FROM refunds WHERE id = (v_res->>'refund_id')::uuid));
  PERFORM set_config('adr064c.refund_post', v_res->>'refund_id', true);

  -- Gain postérieur : la reprise reste, et la garde P0020 aussi.
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 100000, 'cash_received', 100000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  v_oid := (v_env->>'order_id')::uuid;
  UPDATE customers SET loyalty_points = 0 WHERE id = v_cust;
  BEGIN
    PERFORM void_order_rpc_v15(v_oid, 'ADR064 post-cutover void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
    v_msg := 'no error';
  EXCEPTION WHEN SQLSTATE 'P0020' THEN v_msg := SQLERRM; END;
  INSERT INTO cutover_checks(name, passed) VALUES ('post-cutover void of spent earned points is still blocked (P0020)',
    v_msg = 'loyalty_points_unavailable');
  UPDATE customers SET loyalty_points = 2 WHERE id = v_cust;
  SELECT lifetime_points INTO v_lt_before FROM customers WHERE id = v_cust;
  PERFORM void_order_rpc_v15(v_oid, 'ADR064 post-cutover void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
  INSERT INTO cutover_checks(name, passed) VALUES ('post-cutover void still takes back the 2 earned points',
    (SELECT loyalty_points = 0 AND lifetime_points = v_lt_before - 2 FROM customers WHERE id = v_cust));

  -- ── Droits et versions ───────────────────────────────────────────────────
  INSERT INTO cutover_checks(name, passed) VALUES ('old versions dropped, new ones service_role only, helper closed',
    to_regprocedure('public.refund_order_rpc_v15(uuid,jsonb,jsonb,text,uuid,uuid,uuid,text,uuid)') IS NULL
    AND to_regprocedure('public.void_order_rpc_v14(uuid,text,uuid,uuid,uuid,text,uuid)') IS NULL
    AND NOT has_function_privilege('authenticated', 'public.refund_order_rpc_v16(uuid,jsonb,jsonb,text,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.void_order_rpc_v15(uuid,text,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    AND has_function_privilege('service_role', 'public.void_order_rpc_v15(uuid,text,uuid,uuid,uuid,text,uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public._loyalty_before_card_v1(timestamptz)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public._loyalty_before_card_v1(timestamptz)', 'EXECUTE'));
END
$test$;

-- Les JE de remboursement (trigger de contrainte différé) sont émises ici, avec
-- les moyens de remboursement déjà écrits, comme au COMMIT réel.
SET CONSTRAINTS ALL IMMEDIATE;
INSERT INTO cutover_checks(name, passed)
SELECT 'pre-cutover refund JE balanced, no loyalty liability line', found AND balanced AND NOT liability
  FROM pg_temp.je('sale_refund', current_setting('adr064c.refund_earned')::uuid);
INSERT INTO cutover_checks(name, passed)
SELECT 'pre-cutover redeemed refund JE balanced, no DR discount / CR liability', found AND balanced AND NOT liability
  FROM pg_temp.je('sale_refund', current_setting('adr064c.refund_redeemed')::uuid);
INSERT INTO cutover_checks(name, passed)
SELECT 'post-cutover redeemed refund JE re-credits the liability and stays balanced', found AND balanced AND liability
  FROM pg_temp.je('sale_refund', current_setting('adr064c.refund_post')::uuid);

SELECT ok(COALESCE(passed, false), name) FROM cutover_checks ORDER BY seq;
SELECT * FROM finish();
ROLLBACK;
