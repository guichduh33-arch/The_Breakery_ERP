-- supabase/tests/antifraud_lot4_compta_b2b.test.sql
--
-- Lot antifraude 4, comptabilité et B2B (2026-12-05) — migration 20261205000008.
--   ADR-055 règle 7 : annuler une commande B2B livrée est réservé au SUPER_ADMIN.
--   ADR-055 règle 8 / ADR-056 : le créateur d'un bon ne le paie pas, sauf
--     SUPER_ADMIN (exemption tracée `po.payment.self_paid`).
--   ADR-055 règle 9 : verrouiller une période ou clôturer un exercice est
--     réservé au SUPER_ADMIN ; le refus ne consomme pas de tentative de PIN.
-- Autonome (aucun helper) : exécutable via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(14);
CREATE TEMP TABLE lot4c_results (name text, passed boolean);

DO $test$
DECLARE
  super_auth uuid := '00000000-0000-0000-0000-000000000001';
  manager_auth uuid := '00000000-0000-0000-0000-000000000004';
  manager_profile uuid; super_profile uuid;
  admin_auth uuid := gen_random_uuid(); admin_profile uuid := gen_random_uuid();
  customer uuid := gen_random_uuid(); b2b_order uuid := gen_random_uuid();
  supplier uuid := gen_random_uuid();
  po_manager uuid := gen_random_uuid(); po_super uuid := gen_random_uuid();
  v_period uuid; v_attempts int; v_po uuid;
  envelope jsonb; refused boolean;
BEGIN
  SELECT id INTO manager_profile FROM user_profiles WHERE auth_user_id = manager_auth AND deleted_at IS NULL;
  SELECT id INTO super_profile FROM user_profiles WHERE auth_user_id = super_auth AND deleted_at IS NULL;
  IF manager_profile IS NULL OR super_profile IS NULL THEN RAISE EXCEPTION 'Missing seeded profiles'; END IF;

  INSERT INTO auth.users(id) VALUES (admin_auth);
  INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active) VALUES
    (admin_profile, admin_auth, 'ADMIN', 'L4C-A-' || left(admin_profile::text, 6), 'Lot4 compta admin',
      extensions.crypt('285741', extensions.gen_salt('bf')), true);

  -- Règle 7 : commande B2B en attente, déjà livrée.
  INSERT INTO customers(id, name, customer_type, b2b_current_balance)
    VALUES (customer, 'Lot4 B2B customer', 'b2b', 120000);
  INSERT INTO orders(id, order_number, order_type, status, customer_id, subtotal, tax_amount, total, b2b_delivered_at)
    VALUES (b2b_order, 'L4C-' || left(b2b_order::text, 8), 'b2b', 'b2b_pending', customer, 120000, 0, 120000, now());

  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager_auth)::text, true);
  refused := false;
  BEGIN
    UPDATE public.user_profiles SET pin_hash=hash_pin('112233'),failed_login_attempts=0,locked_until=NULL WHERE auth_user_id=auth.uid(); PERFORM cancel_b2b_order_v7(b2b_order,'Lot4 manager cancel','112233');
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM = 'delivered_b2b_cancel_super_admin_only'; END;
  INSERT INTO lot4c_results VALUES ('T1 a manager cannot cancel a delivered B2B order', refused);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', super_auth)::text, true);
  UPDATE public.user_profiles SET pin_hash=hash_pin('112233'),failed_login_attempts=0,locked_until=NULL WHERE auth_user_id=auth.uid(); PERFORM cancel_b2b_order_v7(b2b_order,'Lot4 owner cancel','112233');
  INSERT INTO lot4c_results VALUES ('T2 the owner cancels a delivered B2B order, traced as delivered',
    (SELECT status = 'voided' FROM orders WHERE id = b2b_order)
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = b2b_order AND action = 'b2b.order.cancelled'
                  AND (metadata->>'was_delivered')::boolean));

  -- Règle 9 : refus avant le PIN (aucune tentative comptée).
  SELECT id INTO v_period FROM fiscal_periods WHERE status = 'open' ORDER BY period_start DESC LIMIT 1;
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = manager_profile;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager_auth)::text, true);
  refused := false;
  BEGIN
    PERFORM close_fiscal_period_v4(v_period, '000000', true, 'Lot4 manager lock');
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM = 'fiscal_lock_super_admin_only'; END;
  SELECT failed_login_attempts INTO v_attempts FROM user_profiles WHERE id = manager_profile;
  INSERT INTO lot4c_results VALUES ('T3 a manager cannot lock a period, and no PIN attempt is spent',
    refused AND COALESCE(v_attempts, 0) = 0
    AND (SELECT status = 'open' FROM fiscal_periods WHERE id = v_period));

  refused := false;
  BEGIN
    PERFORM close_fiscal_year_v4(2020, '000000');
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM = 'fiscal_year_close_super_admin_only'; END;
  INSERT INTO lot4c_results VALUES ('T4 a manager cannot close a fiscal year', refused);

  -- Règle 9 : la clôture simple (sans verrou) reste ouverte au manager jusqu'au PIN.
  UPDATE user_profiles SET pin_hash = extensions.crypt('285741', extensions.gen_salt('bf')) WHERE id = manager_profile;
  envelope := close_fiscal_period_v4(v_period, '918273', false, NULL);
  INSERT INTO lot4c_results VALUES ('T5 a manager still reaches the PIN check for a plain close',
    envelope->>'error' = 'invalid_pin');

  -- Règle 8 : deux bons, l'un créé par le manager, l'autre par le propriétaire.
  INSERT INTO suppliers(id, code, name) VALUES (supplier, 'L4C-' || left(supplier::text, 8), 'Lot4 supplier');
  INSERT INTO purchase_orders(id, po_number, supplier_id, total_amount, created_by) VALUES
    (po_manager, 'L4C-M-' || left(po_manager::text, 8), supplier, 80000, manager_profile),
    (po_super,   'L4C-S-' || left(po_super::text, 8),   supplier, 70000, super_profile);
  FOREACH v_po IN ARRAY ARRAY[po_manager, po_super] LOOP
    INSERT INTO storage.objects(bucket_id, name, owner_id, metadata)
      VALUES ('purchase-invoices', 'purchase-orders/' || v_po || '/lot4.pdf', super_auth::text,
              jsonb_build_object('mimetype', 'application/pdf', 'size', 7));
    UPDATE purchase_orders SET invoice_path = 'purchase-orders/' || v_po || '/lot4.pdf' WHERE id = v_po;
  END LOOP;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager_auth)::text, true);
  refused := false;
  BEGIN
    PERFORM record_po_payment_v4(po_manager, 10000, 'transfer', NULL, gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM = 'payer_is_po_creator'; END;
  INSERT INTO lot4c_results VALUES ('T6 a manager cannot pay a purchase order he created', refused);

  refused := false;
  BEGIN
    PERFORM record_supplier_payment_v3(supplier, ARRAY[po_manager], 10000, 'transfer', NULL, now(), gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0003' THEN refused := SQLERRM LIKE 'payer_is_po_creator%'; END;
  INSERT INTO lot4c_results VALUES ('T7 a manager cannot pay his own order through a supplier payment', refused);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_auth)::text, true);
  envelope := record_po_payment_v4(po_manager, 10000, 'transfer', NULL, gen_random_uuid());
  INSERT INTO lot4c_results VALUES ('T8 another profile pays the manager''s order',
    (envelope->>'amount_paid')::numeric = 10000
    AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = po_manager AND action = 'po.payment.self_paid'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', super_auth)::text, true);
  envelope := record_po_payment_v4(po_super, 20000, 'transfer', NULL, gen_random_uuid());
  INSERT INTO lot4c_results VALUES ('T9 the owner pays his own order, and the exemption is traced',
    (envelope->>'amount_paid')::numeric = 20000
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = po_super AND action = 'po.payment.self_paid'
                  AND (metadata->>'self_payment')::boolean AND metadata->>'role' = 'SUPER_ADMIN'));

  envelope := record_supplier_payment_v3(supplier, ARRAY[po_super], 5000, 'transfer', NULL, now(), gen_random_uuid());
  INSERT INTO lot4c_results VALUES ('T10 the owner''s supplier payment on his own order is traced too',
    (SELECT count(*) = 2 FROM audit_logs WHERE entity_id = po_super AND action = 'po.payment.self_paid'));
END
$test$;

SELECT ok(passed, name) FROM lot4c_results ORDER BY name;

SELECT ok(to_regprocedure('public.cancel_b2b_order_v5(uuid, text, uuid)') IS NULL
  AND to_regprocedure('public.close_fiscal_period_v3(uuid, text, boolean, text)') IS NULL
  AND to_regprocedure('public.close_fiscal_year_v3(integer, text)') IS NULL
  AND to_regprocedure('public.record_po_payment_v3(uuid, numeric, text, text, uuid, timestamptz)') IS NULL
  AND to_regprocedure('public.record_supplier_payment_v2(uuid, uuid[], numeric, text, text, timestamptz, uuid)') IS NULL,
  'T11 previous versions are dropped');
SELECT ok(NOT bool_or(has_function_privilege('anon', f, 'EXECUTE')),
  'T12 anon cannot execute the new versions')
  FROM unnest(ARRAY['public.cancel_b2b_order_v7(uuid, text, text, uuid)', 'public.close_fiscal_period_v4(uuid, text, boolean, text)',
    'public.close_fiscal_year_v4(integer, text)', 'public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz)',
    'public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid)']) f;
SELECT ok(NOT bool_or(has_function_privilege('public', f, 'EXECUTE')),
  'T13 PUBLIC cannot execute the new versions')
  FROM unnest(ARRAY['public.cancel_b2b_order_v7(uuid, text, text, uuid)', 'public.close_fiscal_period_v4(uuid, text, boolean, text)',
    'public.close_fiscal_year_v4(integer, text)', 'public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz)',
    'public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid)']) f;
SELECT ok(bool_and(has_function_privilege('authenticated', f, 'EXECUTE')),
  'T14 authenticated can execute the new versions')
  FROM unnest(ARRAY['public.cancel_b2b_order_v7(uuid, text, text, uuid)', 'public.close_fiscal_period_v4(uuid, text, boolean, text)',
    'public.close_fiscal_year_v4(integer, text)', 'public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz)',
    'public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid)']) f;

SELECT * FROM finish();
ROLLBACK;
