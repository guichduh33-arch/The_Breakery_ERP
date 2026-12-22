-- supabase/tests/backoffice_off_till_order.test.sql
--
-- ADR-077 (2026-12-22) — migration 20261222000001 : le super admin saisit une
-- commande au back-office, payée hors caisse (aucune session) ou laissée en
-- ardoise. Droits, prix serveur, PB1, paiements sans session, JE de vente
-- (espèces au coffre non déposé), stock, ardoise (créance clients), refus,
-- idempotence et trace.
-- Autonome (aucun helper) : exécutable via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(22);
CREATE TEMP TABLE bo_results (name text, passed boolean);

DO $test$
DECLARE
  owner_auth uuid := gen_random_uuid(); owner_p uuid := gen_random_uuid();
  admin_auth uuid := gen_random_uuid(); admin_p uuid := gen_random_uuid();
  cashier_auth uuid := gen_random_uuid(); cashier_p uuid := gen_random_uuid();
  v_cat uuid; v_prod uuid; v_customer uuid; v_b2b uuid;
  key_qris uuid := gen_random_uuid(); key_cash uuid := gen_random_uuid();
  key_tab uuid := gen_random_uuid();
  r jsonb; r2 jsonb; v_err text; v_order orders%ROWTYPE; v_je uuid; v_n int;
  v_stock_before numeric; v_stock_after numeric; v_items jsonb;
BEGIN
  INSERT INTO auth.users(id) VALUES (owner_auth), (admin_auth), (cashier_auth);
  INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active) VALUES
    (owner_p, owner_auth, 'SUPER_ADMIN', 'BO-S-' || left(owner_p::text, 6), 'BO owner fixture',
      extensions.crypt('285741', extensions.gen_salt('bf')), true),
    (admin_p, admin_auth, 'ADMIN', 'BO-A-' || left(admin_p::text, 6), 'BO admin fixture',
      extensions.crypt('364152', extensions.gen_salt('bf')), true),
    (cashier_p, cashier_auth, 'CASHIER', 'BO-C-' || left(cashier_p::text, 6), 'BO cashier fixture',
      extensions.crypt('475263', extensions.gen_salt('bf')), true);

  INSERT INTO categories (name, slug, category_type, dispatch_station, is_active)
    VALUES ('ADR077 BO', 'adr077-bo-' || left(gen_random_uuid()::text, 8), 'finished', 'none', true)
    RETURNING id INTO v_cat;
  INSERT INTO products (sku, name, category_id, retail_price, current_stock, unit,
                        cost_price, product_type, is_active, track_inventory, is_display_item)
    VALUES ('ADR077-' || left(gen_random_uuid()::text, 8), 'adr077 bo product', v_cat, 35000, 100, 'pcs', 1,
            'finished', true, true, false)
    RETURNING id INTO v_prod;
  INSERT INTO customers(name) VALUES ('ADR077 staff fixture') RETURNING id INTO v_customer;
  INSERT INTO customers(name, customer_type) VALUES ('ADR077 b2b fixture', 'b2b') RETURNING id INTO v_b2b;

  -- Le prix envoyé par le client est faux à dessein : le serveur l'ignore.
  v_items := jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 2, 'unit_price', 1));

  INSERT INTO bo_results VALUES ('T01 anonymous callers and PUBLIC cannot execute',
    NOT has_function_privilege('anon',
      'public.create_backoffice_order_v1(jsonb,jsonb,uuid,uuid,order_type,text,boolean)', 'EXECUTE')
    AND NOT EXISTS (SELECT 1 FROM pg_proc pr, aclexplode(pr.proacl) a
      WHERE pr.oid = 'public.create_backoffice_order_v1(jsonb,jsonb,uuid,uuid,order_type,text,boolean)'::regprocedure
        AND a.grantee = 0));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', cashier_auth)::text, true);
  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"cash","amount":70000}]', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0003' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T02 a cashier is refused', v_err LIKE 'permission_denied%');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_auth)::text, true);
  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"cash","amount":70000}]', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0003' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T03 an admin who is not the owner is refused', v_err LIKE 'permission_denied%');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', owner_auth)::text, true);

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"qris","amount":70000}]', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T04 a non-cash payment needs a reference', v_err = 'reference_required');

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"cash","amount":60000}]', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T05 payments must equal the server total', v_err LIKE 'payments_total_mismatch%');

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"store_credit","amount":70000,"reference":"x"}]',
      gen_random_uuid(), v_customer);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T06 store credit is not an off-till method', v_err = 'invalid_payment_method');

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"cash","amount":70000}]', gen_random_uuid(), v_b2b);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T07 a B2B customer goes through the B2B flow', v_err = 'customer_is_b2b');

  SELECT current_stock INTO v_stock_before FROM products WHERE id = v_prod;
  r := create_backoffice_order_v1(v_items,
    '[{"method":"qris","amount":70000,"reference":"QR-123"}]', key_qris, NULL, 'take_out', 'Catering');
  SELECT * INTO v_order FROM orders WHERE id = (r->>'order_id')::uuid;
  INSERT INTO bo_results VALUES ('T08 a paid order uses the server price and the BO number',
    (r->>'total')::numeric = 70000 AND v_order.order_number ~ '^BO[0-9]{11,}$'
    AND (SELECT sum(line_total) FROM order_items WHERE order_id = v_order.id) = 70000);
  INSERT INTO bo_results VALUES ('T09 the order has no session and comes from the back-office',
    v_order.session_id IS NULL AND v_order.created_via = 'backoffice' AND v_order.status = 'completed'
    AND v_order.notes = 'Catering');
  INSERT INTO bo_results VALUES ('T10 its payment is attached to no shift',
    (SELECT count(*) FROM order_payments WHERE order_id = v_order.id AND session_id IS NULL
       AND method = 'qris' AND reference = 'QR-123') = 1
    AND NOT EXISTS (SELECT 1 FROM order_payments WHERE order_id = v_order.id AND session_id IS NOT NULL));
  v_je := (r->>'je_id')::uuid;
  INSERT INTO bo_results VALUES ('T11 the sale entry credits 4100 and PB1 and debits the QRIS account',
    v_je IS NOT NULL
    AND (SELECT sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je
          AND account_id = resolve_mapping_account('SALE_POS_REVENUE')) = v_order.total - v_order.tax_amount
    AND (SELECT sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je
          AND account_id = resolve_mapping_account('SALE_PB1_TAX')) = v_order.tax_amount
    AND (SELECT sum(debit) FROM journal_entry_lines WHERE journal_entry_id = v_je
          AND account_id = resolve_mapping_account('SALE_PAYMENT_QRIS')) = 70000
    AND (SELECT sum(debit) - sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je) = 0);
  SELECT current_stock INTO v_stock_after FROM products WHERE id = v_prod;
  INSERT INTO bo_results VALUES ('T12 the stock is deducted as at the till',
    v_stock_before - v_stock_after = 2
    AND EXISTS (SELECT 1 FROM stock_movements WHERE product_id = v_prod AND reference_id = v_order.id));
  INSERT INTO bo_results VALUES ('T13 the creation is written to the audit trail',
    EXISTS (SELECT 1 FROM audit_logs WHERE action = 'order.backoffice_created'
      AND entity_id = v_order.id AND actor_id = owner_p));

  r2 := create_backoffice_order_v1(v_items,
    '[{"method":"qris","amount":70000,"reference":"QR-123"}]', key_qris, NULL, 'take_out', 'Catering');
  INSERT INTO bo_results VALUES ('T14 a retry with the same key replays the first result',
    (r2->>'idempotent_replay')::boolean AND r2->>'order_id' = r->>'order_id'
    AND (SELECT count(*) FROM orders WHERE idempotency_key = key_qris) = 1);

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items,
      '[{"method":"qris","amount":70000,"reference":"QR-999"}]', key_qris, NULL, 'take_out', 'Catering');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T15 the same key with another request is refused', v_err = 'idempotency_key_reused');

  r := create_backoffice_order_v1(v_items, '[{"method":"cash","amount":70000}]', key_cash, v_customer);
  v_je := (r->>'je_id')::uuid;
  INSERT INTO bo_results VALUES ('T16 off-till cash goes to the undeposited safe, not to a drawer',
    (SELECT sum(debit) FROM journal_entry_lines WHERE journal_entry_id = v_je
       AND account_id = resolve_mapping_account('CASH_WALLET_UNDEPOSITED')) = 70000
    AND NOT EXISTS (SELECT 1 FROM journal_entry_lines WHERE journal_entry_id = v_je
       AND account_id = resolve_mapping_account('SALE_PAYMENT_CASH')
       AND resolve_mapping_account('SALE_PAYMENT_CASH') <> resolve_mapping_account('CASH_WALLET_UNDEPOSITED')));

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[]', gen_random_uuid(), NULL, 'take_out', NULL, true);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T17 a tab needs a customer', v_err = 'outstanding_requires_customer');

  v_err := NULL;
  BEGIN
    PERFORM create_backoffice_order_v1(v_items, '[{"method":"cash","amount":70000}]', gen_random_uuid(),
      v_customer, 'take_out', NULL, true);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO bo_results VALUES ('T18 a tab takes no payment', v_err = 'outstanding_takes_no_payment');

  r := create_backoffice_order_v1(v_items, '[]', key_tab, v_customer, 'take_out', 'Staff drink', true);
  SELECT * INTO v_order FROM orders WHERE id = (r->>'order_id')::uuid;
  INSERT INTO bo_results VALUES ('T19 a tab stays unpaid with no session and no payment',
    v_order.outstanding_at IS NOT NULL AND v_order.status = 'pending_payment' AND v_order.session_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM order_payments WHERE order_id = v_order.id));
  v_je := (r->>'je_id')::uuid;
  INSERT INTO bo_results VALUES ('T20 a tab books a customer receivable against sales and PB1',
    (SELECT sum(debit) FROM journal_entry_lines WHERE journal_entry_id = v_je
       AND account_id = resolve_mapping_account('POS_RECEIVABLE')) = v_order.total
    AND (SELECT sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je
       AND account_id = resolve_mapping_account('SALE_POS_REVENUE')) = v_order.total - v_order.tax_amount
    AND (SELECT sum(debit) - sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je) = 0);
  SELECT count(*) INTO v_n FROM list_pos_outstanding_v1('ADR077 staff fixture', 0, 50) l
   WHERE l.order_id = v_order.id;
  INSERT INTO bo_results VALUES ('T21 the tab is listed with the other open tabs', v_n = 1);

  INSERT INTO bo_results VALUES ('T22 none of these orders is attached to a shift',
    NOT EXISTS (SELECT 1 FROM orders WHERE created_via = 'backoffice' AND session_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM order_payments p JOIN orders o ON o.id = p.order_id
      WHERE o.created_via = 'backoffice' AND p.session_id IS NOT NULL));
END $test$;

SELECT ok(passed, name) FROM bo_results ORDER BY name;
SELECT * FROM finish();
ROLLBACK;
