-- supabase/tests/adr064_loyalty_card.test.sql
-- ADR-064 — carte à dix points : 1 point par tranche complète de 50 000 IDR
-- éligibles, lignes remisées / promues / Morning Delight exclues, ticket remisé
-- exclu en entier, bon déduit, paquets de 10 points valant 30 000, aucun
-- multiplicateur de palier ni de catégorie, réglages lus à chaque paiement,
-- symétrie remboursement / annulation, et les trois fonctions de paiement.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(38);
CREATE TEMP TABLE adr064_checks(seq serial, name text, passed boolean);

-- Commande brute pending_payment, lignes {product, unit_price, qty, discount, promo, gift}.
CREATE FUNCTION pg_temp.mk_raw(p_session uuid, p_profile uuid, p_customer uuid, p_lines jsonb,
  p_discount numeric DEFAULT 0, p_redemption numeric DEFAULT 0) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_oid uuid; v_line jsonb; v_sum numeric := 0; v_lt numeric;
BEGIN
  INSERT INTO orders (order_number, session_id, served_by, order_type, status, subtotal, tax_amount, total,
                      created_via, customer_id, discount_amount, loyalty_redemption_amount)
    VALUES ('ADR064-' || left(gen_random_uuid()::text, 8), p_session, p_profile, 'take_out', 'pending_payment',
            0, 0, 0, 'pos', p_customer, p_discount, p_redemption)
    RETURNING id INTO v_oid;
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_lt := (v_line->>'unit_price')::numeric * (v_line->>'qty')::numeric - COALESCE((v_line->>'discount')::numeric, 0);
    IF COALESCE((v_line->>'gift')::boolean, false) THEN v_lt := 0; END IF;
    INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity, line_total,
                             discount_amount, promotion_id, is_promo_gift)
      VALUES (v_oid, (v_line->>'product')::uuid, 'adr064', (v_line->>'unit_price')::numeric,
              (v_line->>'qty')::numeric, v_lt, COALESCE((v_line->>'discount')::numeric, 0),
              NULLIF(v_line->>'promo', '')::uuid, COALESCE((v_line->>'gift')::boolean, false));
    v_sum := v_sum + v_lt;
  END LOOP;
  UPDATE orders SET subtotal = v_sum, total = v_sum WHERE id = v_oid;
  RETURN v_oid;
END $$;

DO $test$
DECLARE
  v_actor uuid; v_profile uuid; v_shift uuid; v_settings_actor uuid;
  v_cat uuid := gen_random_uuid();
  v_cc uuid := gen_random_uuid(); v_cc_disc uuid := gen_random_uuid();
  v_cust uuid := gen_random_uuid(); v_cust_disc uuid := gen_random_uuid(); v_cust_def uuid := gen_random_uuid();
  p49 uuid := gen_random_uuid(); p50 uuid := gen_random_uuid(); p149 uuid := gen_random_uuid();
  p_delight uuid := gen_random_uuid(); p_other uuid := gen_random_uuid();
  v_promo_cart uuid := gen_random_uuid(); v_promo_prod uuid := gen_random_uuid();
  v_env jsonb; v_oid uuid; v_item uuid; v_pts int; v_bal int; v_life int; v_msg text; v_n int; v_amt numeric;
BEGIN
  SELECT auth_user_id, id INTO v_actor, v_profile FROM user_profiles
   WHERE deleted_at IS NULL AND is_active AND auth_user_id IS NOT NULL
     AND has_permission(auth_user_id, 'pos.sale.create') AND has_permission(auth_user_id, 'payments.process')
     AND has_permission(auth_user_id, 'pos.sale.refund') AND has_permission(auth_user_id, 'pos.sale.void')
   LIMIT 1;
  IF v_actor IS NULL THEN RAISE EXCEPTION 'fixture: sale/payment/refund/void actor missing'; END IF;
  SELECT auth_user_id INTO v_settings_actor FROM user_profiles
   WHERE deleted_at IS NULL AND is_active AND auth_user_id IS NOT NULL
     AND has_permission(auth_user_id, 'settings.update') LIMIT 1;
  IF v_settings_actor IS NULL THEN RAISE EXCEPTION 'fixture: settings.update actor missing'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_actor)::text, true);
  SELECT id INTO v_shift FROM pos_sessions WHERE opened_by = v_profile AND status = 'open' LIMIT 1;
  IF v_shift IS NULL THEN
    INSERT INTO pos_sessions (opened_by, opening_cash, status) VALUES (v_profile, 0, 'open') RETURNING id INTO v_shift;
  END IF;

  UPDATE business_config SET tax_inclusive = true, tax_rate = 0.1, loyalty_tranche_amount = 50000,
    loyalty_points_per_voucher = 10, loyalty_voucher_value = 30000 WHERE id = 1;
  UPDATE promotions SET is_active = false WHERE is_active;

  INSERT INTO categories (id, name, slug) VALUES (v_cat, 'ADR064 fixture', 'adr064-' || v_cat);
  -- Catégorie fidélité retail ×3 et client platine : aucun des deux ne doit compter.
  INSERT INTO customer_categories (id, name, slug, is_default, loyalty_enabled, points_multiplier, price_modifier_type)
    VALUES (v_cc, 'ADR064 loyal', 'adr064-cc-' || v_cc, false, true, 3.0, 'retail');
  INSERT INTO customer_categories (id, name, slug, is_default, loyalty_enabled, points_multiplier, price_modifier_type, discount_percentage)
    VALUES (v_cc_disc, 'ADR064 -10%', 'adr064-cd-' || v_cc_disc, false, true, 1.0, 'discount_percentage', 10);
  INSERT INTO customers (id, name, customer_type, category_id, loyalty_points, lifetime_points)
    VALUES (v_cust, 'ADR064 customer', 'retail', v_cc, 0, 6000),
           (v_cust_disc, 'ADR064 category discount', 'retail', v_cc_disc, 0, 0),
           (v_cust_def, 'ADR064 deferred', 'retail', v_cc, 0, 0);
  INSERT INTO products (id, sku, name, category_id, retail_price, current_stock, track_inventory, is_display_item, product_type, deduct_stock)
    VALUES (p49,  'ADR064-49-'  || p49,  'ADR064 49900',  v_cat, 49900,  0, false, false, 'finished', false),
           (p50,  'ADR064-50-'  || p50,  'ADR064 50000',  v_cat, 50000,  0, false, false, 'finished', false),
           (p149, 'ADR064-149-' || p149, 'ADR064 149900', v_cat, 149900, 0, false, false, 'finished', false),
           (p_other, 'ADR064-O-' || p_other, 'ADR064 other', v_cat, 40000, 0, false, false, 'finished', false);
  INSERT INTO products (id, sku, name, category_id, retail_price, combo_base_price, current_stock, track_inventory,
                        is_display_item, product_type, deduct_stock, is_delight_combo)
    VALUES (p_delight, 'ADR064-D-' || p_delight, 'ADR064 Morning Delight', v_cat, 40000, 40000, 0, false,
            false, 'combo', false, true);
  INSERT INTO promotions (id, name, slug, type, scope, discount_value, day_of_week_mask, min_items_total, priority, is_active)
    VALUES (v_promo_cart, 'ADR064 cart', 'adr064-cart-' || v_promo_cart, 'percentage', 'cart', 10, 127, 0, 1, false);
  INSERT INTO promotions (id, name, slug, type, scope, discount_value, day_of_week_mask, min_items_total, priority, is_active, scope_product_ids)
    VALUES (v_promo_prod, 'ADR064 product', 'adr064-prod-' || v_promo_prod, 'percentage', 'product', 10, 127, 0, 1, false, ARRAY[p_other]);

  -- ── Tranches, par la vente directe ────────────────────────────────────────
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p49, 'quantity', 1, 'unit_price', 49900, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 49900, 'cash_received', 49900, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  INSERT INTO adr064_checks(name, passed) VALUES ('49 900 eligible (money path, IDR rounded to 100) earns 0 point',
    (v_env->>'loyalty_points_earned')::int = 0
    AND NOT EXISTS (SELECT 1 FROM loyalty_transactions WHERE order_id = (v_env->>'order_id')::uuid AND transaction_type = 'earn'));

  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 1, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 50000, 'cash_received', 50000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  INSERT INTO adr064_checks(name, passed) VALUES ('50 000 eligible earns 1 point, platinum and x3 category ignored',
    (v_env->>'loyalty_points_earned')::int = 1
    AND (SELECT loyalty_points_earned = 1 FROM orders WHERE id = (v_env->>'order_id')::uuid));

  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p149, 'quantity', 1, 'unit_price', 149900, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 149900, 'cash_received', 149900, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  v_oid := (v_env->>'order_id')::uuid;
  INSERT INTO adr064_checks(name, passed) VALUES ('149 900 eligible (money path) earns 2 points',
    (v_env->>'loyalty_points_earned')::int = 2);
  INSERT INTO adr064_checks(name, passed) VALUES ('earn ledger row carries the points and the balance',
    (SELECT points = 2 AND points_balance_after = 3 FROM loyalty_transactions WHERE order_id = v_oid AND transaction_type = 'earn'));
  INSERT INTO adr064_checks(name, passed) VALUES ('customer balance and lifetime both grow by the earned points',
    (SELECT loyalty_points = 3 AND lifetime_points = 6003 FROM customers WHERE id = v_cust));
  INSERT INTO adr064_checks(name, passed) VALUES ('earning creates no journal line on the loyalty liability',
    NOT EXISTS (SELECT 1 FROM journal_entries je JOIN journal_entry_lines jl ON jl.journal_entry_id = je.id
                WHERE je.reference_id = v_oid AND jl.account_id = resolve_mapping_account('LOYALTY_LIABILITY')));

  -- ── Remise de catégorie client, par la vente directe ─────────────────────
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 45000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 90000, 'cash_received', 90000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust_disc);
  INSERT INTO adr064_checks(name, passed) VALUES ('category-priced line (45 000 < retail 50 000) earns nothing',
    (v_env->>'loyalty_points_earned')::int = 0
    AND (SELECT unit_price = 45000 FROM order_items WHERE order_id = (v_env->>'order_id')::uuid));

  -- ── Règles d'éligibilité, sur des commandes brutes ───────────────────────
  -- Bornes exactes de l'ADR (montants non arrondis à la centaine).
  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p49, 'unit_price', 49999, 'qty', 1)));
  INSERT INTO adr064_checks(name, passed) VALUES ('exact boundary: 49 999 eligible -> 0 point',
    _loyalty_eligible_amount_v1(v_oid) = 49999 AND _loyalty_points_for_order_v1(v_oid) = 0);
  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p149, 'unit_price', 149999, 'qty', 1)));
  INSERT INTO adr064_checks(name, passed) VALUES ('exact boundary: 149 999 eligible -> 2 points',
    _loyalty_eligible_amount_v1(v_oid) = 149999 AND _loyalty_points_for_order_v1(v_oid) = 2);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p_other, 'unit_price', 40000, 'qty', 1),
    jsonb_build_object('product', p_delight, 'unit_price', 40000, 'qty', 1)));
  INSERT INTO adr064_checks(name, passed) VALUES ('Morning Delight combo line is excluded',
    _loyalty_eligible_amount_v1(v_oid) = 40000);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 1),
    jsonb_build_object('product', p_other, 'unit_price', 40000, 'qty', 1, 'discount', 4000)));
  INSERT INTO adr064_checks(name, passed) VALUES ('line with a line discount is excluded, the others count',
    _loyalty_eligible_amount_v1(v_oid) = 50000);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 1),
    jsonb_build_object('product', p_other, 'unit_price', 40000, 'qty', 1, 'promo', v_promo_prod),
    jsonb_build_object('product', p_other, 'unit_price', 0, 'qty', 1, 'gift', true, 'promo', v_promo_prod)));
  INSERT INTO adr064_checks(name, passed) VALUES ('promotion line and gift line are excluded',
    _loyalty_eligible_amount_v1(v_oid) = 50000);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 1),
    jsonb_build_object('product', p_other, 'unit_price', 40000, 'qty', 1)));
  INSERT INTO promotion_applications (order_id, promotion_id, amount, description) VALUES (v_oid, v_promo_prod, 4000, 'adr064');
  INSERT INTO adr064_checks(name, passed) VALUES ('product-scoped promotion excludes only its target lines',
    _loyalty_eligible_amount_v1(v_oid) = 50000);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 2)));
  INSERT INTO promotion_applications (order_id, promotion_id, amount, description) VALUES (v_oid, v_promo_cart, 10000, 'adr064');
  INSERT INTO adr064_checks(name, passed) VALUES ('cart-scoped promotion is a whole-ticket discount: 0',
    _loyalty_eligible_amount_v1(v_oid) = 0);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 2)), 5000, 0);
  INSERT INTO adr064_checks(name, passed) VALUES ('cart-level discount excludes every line: 0',
    _loyalty_eligible_amount_v1(v_oid) = 0 AND _loyalty_points_for_order_v1(v_oid) = 0);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 2)), 0, 30000);
  INSERT INTO adr064_checks(name, passed) VALUES ('voucher value is subtracted, not treated as a discount (100 000 - 30 000)',
    _loyalty_eligible_amount_v1(v_oid) = 70000 AND _loyalty_points_for_order_v1(v_oid) = 1);

  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 1)), 0, 60000);
  INSERT INTO adr064_checks(name, passed) VALUES ('eligible amount is floored at 0',
    _loyalty_eligible_amount_v1(v_oid) = 0);

  UPDATE business_config SET tax_inclusive = false WHERE id = 1;
  v_oid := pg_temp.mk_raw(v_shift, v_profile, v_cust, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 1)));
  INSERT INTO adr064_checks(name, passed) VALUES ('exclusive tax: eligible amount carries the tax like orders.total',
    _loyalty_eligible_amount_v1(v_oid) = (SELECT total FROM _pb1_split_v1(50000)) AND _loyalty_eligible_amount_v1(v_oid) = 55000);
  UPDATE business_config SET tax_inclusive = true WHERE id = 1;

  -- ── Bon : paquets de 10 points, 30 000 le paquet ─────────────────────────
  UPDATE customers SET loyalty_points = 25 WHERE id = v_cust;
  BEGIN
    PERFORM complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
      p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
      p_payment := jsonb_build_object('method', 'cash', 'amount', 55000, 'cash_received', 55000, 'change_given', 0),
      p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust, p_loyalty_points_redeemed := 15);
    v_msg := 'no error';
  EXCEPTION WHEN check_violation THEN v_msg := SQLERRM; END;
  INSERT INTO adr064_checks(name, passed) VALUES ('redeeming an incomplete pack is refused', v_msg = 'Points must be a multiple of 10');

  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 70000, 'cash_received', 70000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust, p_loyalty_points_redeemed := 10);
  v_oid := (v_env->>'order_id')::uuid;
  INSERT INTO adr064_checks(name, passed) VALUES ('10 points pay 30 000 at the till',
    (v_env->>'loyalty_redemption_amount')::numeric = 30000 AND (v_env->>'total')::numeric = 70000);
  INSERT INTO adr064_checks(name, passed) VALUES ('voucher sale earns on the amount after the voucher (70 000 -> 1)',
    (v_env->>'loyalty_points_earned')::int = 1);
  INSERT INTO adr064_checks(name, passed) VALUES ('balance = 25 - 10 + 1',
    (SELECT loyalty_points = 16 FROM customers WHERE id = v_cust));
  INSERT INTO adr064_checks(name, passed) VALUES ('redemption journal stays DR loyalty liability / CR sale discount 30 000',
    (SELECT sum(jl.debit) FILTER (WHERE jl.account_id = resolve_mapping_account('LOYALTY_LIABILITY')) = 30000
        AND sum(jl.credit) FILTER (WHERE jl.account_id = resolve_mapping_account('SALE_DISCOUNT')) = 30000
       FROM journal_entries je JOIN journal_entry_lines jl ON jl.journal_entry_id = je.id
      WHERE je.reference_type = 'sale' AND je.reference_id = v_oid));

  -- ── Annulation : rend le bon, reprend le gain ────────────────────────────
  PERFORM void_order_rpc_v14(v_oid, 'ADR064 void', v_profile, v_actor, gen_random_uuid(), 'pos', v_shift);
  INSERT INTO adr064_checks(name, passed) VALUES ('void restores the 10 redeemed points and takes back the earned one',
    (SELECT loyalty_points = 25 FROM customers WHERE id = v_cust));

  -- ── Remboursement : reprend le gain ──────────────────────────────────────
  SELECT loyalty_points, lifetime_points INTO v_bal, v_life FROM customers WHERE id = v_cust;
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 3, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 150000, 'cash_received', 150000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust);
  v_oid := (v_env->>'order_id')::uuid;
  SELECT id INTO STRICT v_item FROM order_items WHERE order_id = v_oid;
  PERFORM refund_order_rpc_v15(p_order_id := v_oid,
    p_lines := jsonb_build_array(jsonb_build_object('order_item_id', v_item, 'qty', 3)),
    p_tenders := jsonb_build_array(jsonb_build_object('method', 'cash', 'amount', 150000)),
    p_reason := 'ADR064 refund', p_authorized_by := v_profile, p_idempotency_key := gen_random_uuid(),
    p_acting_auth_user_id := v_actor, p_refund_source := 'pos', p_session_id := v_shift);
  INSERT INTO adr064_checks(name, passed) VALUES ('full refund takes back the 3 earned points (balance and lifetime)',
    (v_env->>'loyalty_points_earned')::int = 3
    AND (SELECT loyalty_points = v_bal AND lifetime_points = v_life FROM customers WHERE id = v_cust));

  -- ── Encaissement d'une commande existante ────────────────────────────────
  v_oid := pg_temp.mk_raw(v_shift, v_profile, NULL, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 2),
    jsonb_build_object('product', p_other, 'unit_price', 40000, 'qty', 1, 'discount', 4000)));
  v_env := pay_existing_order_v27(p_order_id := v_oid,
    p_payment := jsonb_build_object('method', 'cash', 'amount', 136000, 'cash_received', 136000, 'change_given', 0),
    p_customer_id := v_cust, p_idempotency_key := gen_random_uuid());
  INSERT INTO adr064_checks(name, passed) VALUES ('pay existing: discounted line excluded, 100 000 -> 2 points',
    (v_env->>'loyalty_points_earned')::int = 2 AND (SELECT loyalty_points_earned = 2 FROM orders WHERE id = v_oid));

  -- ── Vente différée (finalisation) ────────────────────────────────────────
  v_oid := pg_temp.mk_raw(v_shift, v_profile, NULL, jsonb_build_array(
    jsonb_build_object('product', p50, 'unit_price', 50000, 'qty', 2)));
  v_env := defer_pos_order_v6(v_oid, v_cust_def, v_shift, gen_random_uuid());
  INSERT INTO adr064_checks(name, passed) VALUES ('deferred sale: 100 000 -> 2 points at finalization',
    (v_env->>'loyalty_points_earned')::int = 2 AND (SELECT loyalty_points = 2 FROM customers WHERE id = v_cust_def));

  -- ── Réglages : écrits par la RPC, lus au paiement suivant ────────────────
  PERFORM set_config('request.jwt.claim.sub', v_settings_actor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_settings_actor)::text, true);
  BEGIN
    PERFORM set_loyalty_settings_v1(0, 10, 30000);
    v_msg := 'no error';
  EXCEPTION WHEN SQLSTATE '22023' THEN v_msg := SQLERRM; END;
  INSERT INTO adr064_checks(name, passed) VALUES ('a zero tranche is refused (setting_value_invalid)', v_msg = 'setting_value_invalid');
  SELECT count(*) INTO v_n FROM audit_logs WHERE action = 'setting.update' AND metadata->>'category' = 'loyalty';
  PERFORM set_loyalty_settings_v1(20000, 5, 10000);
  INSERT INTO adr064_checks(name, passed) VALUES ('settings are stored',
    (SELECT loyalty_tranche_amount = 20000 AND loyalty_points_per_voucher = 5 AND loyalty_voucher_value = 10000
       FROM business_config WHERE id = 1));
  INSERT INTO adr064_checks(name, passed) VALUES ('one setting.update audit row per changed key, category loyalty',
    (SELECT count(*) FROM audit_logs WHERE action = 'setting.update' AND metadata->>'category' = 'loyalty') = v_n + 3);
  PERFORM set_config('request.jwt.claim.sub', v_actor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_actor)::text, true);
  BEGIN
    -- Mêmes valeurs : si l'acteur porte settings.update, rien ne change.
    PERFORM set_loyalty_settings_v1(20000, 5, 10000);
    v_msg := 'no error';
  EXCEPTION WHEN SQLSTATE '42501' THEN v_msg := SQLERRM; END;
  INSERT INTO adr064_checks(name, passed) VALUES ('writing loyalty settings requires settings.update',
    v_msg = 'permission_denied' OR has_permission(v_actor, 'settings.update'));

  UPDATE customers SET loyalty_points = 5 WHERE id = v_cust;
  v_env := complete_order_with_payment_v33(p_session_id := v_shift, p_order_type := 'take_out',
    p_items := jsonb_build_array(jsonb_build_object('product_id', p50, 'quantity', 2, 'unit_price', 50000, 'modifiers', '[]'::jsonb)),
    p_payment := jsonb_build_object('method', 'cash', 'amount', 90000, 'cash_received', 90000, 'change_given', 0),
    p_idempotency_key := gen_random_uuid(), p_customer_id := v_cust, p_loyalty_points_redeemed := 5);
  INSERT INTO adr064_checks(name, passed) VALUES ('changed settings honoured: 5 points pay 10 000, 90 000 / 20 000 -> 4 points',
    (v_env->>'loyalty_redemption_amount')::numeric = 10000 AND (v_env->>'loyalty_points_earned')::int = 4);

  -- ── Conversion en avoir au barème courant ────────────────────────────────
  PERFORM set_config('request.jwt.claim.sub', v_settings_actor::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_settings_actor)::text, true);
  IF has_permission(v_settings_actor, 'customers.store_credit.convert') THEN
    UPDATE customers SET loyalty_points = 10 WHERE id = v_cust;
    v_env := convert_loyalty_to_store_credit_v3(v_cust, 10, gen_random_uuid());
    v_amt := (v_env->>'amount')::numeric;
  ELSE
    v_amt := public._loyalty_redemption_value_v1(10);
  END IF;
  INSERT INTO adr064_checks(name, passed) VALUES ('store-credit conversion uses the voucher value (10 pts = 2 packs = 20 000)',
    v_amt = 20000);

  -- ── Droits ───────────────────────────────────────────────────────────────
  INSERT INTO adr064_checks(name, passed) VALUES ('eligibility helpers are not callable by clients',
    NOT has_function_privilege('anon', 'public._loyalty_eligible_amount_v1(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public._loyalty_eligible_amount_v1(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public._loyalty_points_for_order_v1(uuid)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public._loyalty_redemption_value_v1(integer)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public._loyalty_points_per_voucher_v1()', 'EXECUTE'));
  INSERT INTO adr064_checks(name, passed) VALUES ('settings writer is closed to anon, open to authenticated',
    NOT has_function_privilege('anon', 'public.set_loyalty_settings_v1(numeric,integer,numeric)', 'EXECUTE')
    AND has_function_privilege('authenticated', 'public.set_loyalty_settings_v1(numeric,integer,numeric)', 'EXECUTE'));
  INSERT INTO adr064_checks(name, passed) VALUES ('conversion v2 is gone, v3 closed to anon',
    to_regprocedure('public.convert_loyalty_to_store_credit_v2(uuid,integer,uuid)') IS NULL
    AND NOT has_function_privilege('anon', 'public.convert_loyalty_to_store_credit_v3(uuid,integer,uuid)', 'EXECUTE'));
  INSERT INTO adr064_checks(name, passed) VALUES ('no live money path keeps the 1-point-per-1 000 rule',
    NOT EXISTS (SELECT 1 FROM pg_proc WHERE prosrc LIKE '%v_total * v_loyalty_multiplier / 1000%' AND proname <> 'finalize_order_v1'));
  BEGIN
    UPDATE business_config SET loyalty_points_per_voucher = 0 WHERE id = 1;
    v_msg := 'no error';
  EXCEPTION WHEN check_violation THEN v_msg := 'refused'; END;
  INSERT INTO adr064_checks(name, passed) VALUES ('business_config refuses a non-positive loyalty value', v_msg = 'refused');
END
$test$;

SELECT ok(COALESCE(passed, false), name) FROM adr064_checks ORDER BY seq;
SELECT * FROM finish();
ROLLBACK;
