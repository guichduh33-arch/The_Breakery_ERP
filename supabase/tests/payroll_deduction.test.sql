-- supabase/tests/payroll_deduction.test.sql
--
-- ADR-066 (2026-12-09) — migration 20261209000030 : une vente différée d'un
-- membre du personnel se règle par retenue sur salaire. DR 6111 / CR 1131,
-- aucune ligne order_payments, commande payée, remboursement en espèces refusé,
-- PIN de l'appelant, second profil au-dessus de 1 000 000 IDR, idempotence.
-- Autonome (aucun helper) : exécutable via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(21);
CREATE TEMP TABLE pd_results (name text, passed boolean);

DO $test$
DECLARE
  admin_a_auth uuid := gen_random_uuid(); admin_a uuid := gen_random_uuid();
  admin_b_auth uuid := gen_random_uuid(); admin_b uuid := gen_random_uuid();
  cashier_auth uuid := gen_random_uuid(); cashier uuid := gen_random_uuid();
  customer uuid; other_customer uuid; shift uuid;
  o_pending uuid; o_draft uuid; o_big uuid; o_other uuid;
  key_small uuid := gen_random_uuid(); key_big uuid := gen_random_uuid();
  r jsonb; ctx jsonb; v_err text; v_je uuid; v_count int;
BEGIN
  INSERT INTO auth.users(id) VALUES (admin_a_auth), (admin_b_auth), (cashier_auth);
  INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active) VALUES
    (admin_a, admin_a_auth, 'ADMIN', 'PD-A-' || left(admin_a::text, 6), 'Payroll admin A',
      extensions.crypt('285741', extensions.gen_salt('bf')), true),
    (admin_b, admin_b_auth, 'ADMIN', 'PD-B-' || left(admin_b::text, 6), 'Payroll admin B',
      extensions.crypt('364152', extensions.gen_salt('bf')), true),
    (cashier, cashier_auth, 'CASHIER', 'PD-C-' || left(cashier::text, 6), 'Payroll cashier',
      extensions.crypt('475263', extensions.gen_salt('bf')), true);

  INSERT INTO customers(name) VALUES ('Payroll staff fixture') RETURNING id INTO customer;
  INSERT INTO customers(name) VALUES ('Payroll other fixture') RETURNING id INTO other_customer;
  INSERT INTO pos_sessions(opened_by, opening_cash, status) VALUES (admin_a, 0, 'open') RETURNING id INTO shift;
  -- Ventes différées : la vente et sa JE sont hors sujet ici ; seul l'état
  -- outstanding compte pour le règlement.
  INSERT INTO orders(order_number, order_type, status, created_via, session_id, served_by,
    subtotal, tax_amount, total, customer_id, outstanding_at) VALUES
    ('PD-P-' || gen_random_uuid(), 'take_out', 'pending_payment', 'pos', shift, admin_a, 272727.27, 27272.73, 300000, customer, now())
    RETURNING id INTO o_pending;
  INSERT INTO orders(order_number, order_type, status, created_via, session_id, served_by,
    subtotal, tax_amount, total, customer_id, outstanding_at) VALUES
    ('PD-D-' || gen_random_uuid(), 'dine_in', 'draft', 'pos', shift, admin_a, 181818.18, 18181.82, 200000, customer, now())
    RETURNING id INTO o_draft;
  INSERT INTO orders(order_number, order_type, status, created_via, session_id, served_by,
    subtotal, tax_amount, total, customer_id, outstanding_at) VALUES
    ('PD-B-' || gen_random_uuid(), 'take_out', 'pending_payment', 'pos', shift, admin_a, 1363636.36, 136363.64, 1500000, customer, now())
    RETURNING id INTO o_big;
  INSERT INTO orders(order_number, order_type, status, created_via, session_id, served_by,
    subtotal, tax_amount, total, customer_id, outstanding_at) VALUES
    ('PD-O-' || gen_random_uuid(), 'take_out', 'pending_payment', 'pos', shift, admin_a, 90909.09, 9090.91, 100000, other_customer, now())
    RETURNING id INTO o_other;

  INSERT INTO pd_results VALUES ('T01 anonymous callers cannot settle',
    NOT has_function_privilege('anon',
      'public.settle_outstanding_by_payroll_v1(uuid,uuid,uuid[],date,text,text,uuid,uuid,text)', 'EXECUTE'));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', cashier_auth)::text, true);
  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, cashier, ARRAY[o_pending], current_date,
      'Payroll fixture', '475263', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0003' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T02 a profile without manual-entry permission is refused',
    v_err = 'permission_denied');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_a_auth)::text, true);
  ctx := get_payroll_deduction_context_v1(customer);
  INSERT INTO pd_results VALUES ('T03 the context lists the customer''s three unpaid orders, draft included',
    jsonb_array_length(ctx->'open_orders') = 3
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(ctx->'open_orders') e WHERE (e->>'id')::uuid = o_draft));

  r := settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_pending, o_draft], current_date,
    'Payroll fixture', '000000', gen_random_uuid());
  INSERT INTO pd_results VALUES ('T04 a wrong PIN is refused and writes nothing',
    r->>'error' = 'invalid_pin'
    AND NOT EXISTS (SELECT 1 FROM payroll_deductions WHERE customer_id = customer));
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = admin_a;

  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_pending], current_date - 1,
      'Payroll fixture', '285741', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE '22023' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T05 the payroll date cannot precede the sale', v_err = 'entry_date_before_sale');

  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_pending, o_other], current_date,
      'Payroll fixture', '285741', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE '23514' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T06 another customer''s order is refused', v_err = 'outstanding_order_changed');

  r := settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_pending, o_draft], current_date,
    'December payroll', '285741', key_small);
  INSERT INTO pd_results VALUES ('T07 a deduction under 1M settles without a second profile',
    (r->>'ok')::boolean AND (r->>'total')::numeric = 500000 AND (r->>'orders_count')::int = 2);
  v_je := (r->>'journal_entry_id')::uuid;

  INSERT INTO pd_results VALUES ('T08 both orders are paid, the draft included',
    (SELECT count(*) FROM orders WHERE id IN (o_pending, o_draft) AND status IN ('paid', 'completed')) = 2);
  INSERT INTO pd_results VALUES ('T09 the entry debits 6111 and credits 1131 for the same amount',
    (SELECT j.reference_type = 'payroll_deduction' AND j.status = 'posted' FROM journal_entries j WHERE j.id = v_je)
    AND (SELECT sum(l.debit) FROM journal_entry_lines l JOIN accounts a ON a.id = l.account_id
          WHERE l.journal_entry_id = v_je AND a.code = '6111') = 500000
    AND (SELECT sum(l.credit) FROM journal_entry_lines l WHERE l.journal_entry_id = v_je
          AND l.account_id = resolve_mapping_account('POS_RECEIVABLE')) = 500000
    AND (SELECT sum(debit) = sum(credit) FROM journal_entry_lines WHERE journal_entry_id = v_je));
  INSERT INTO pd_results VALUES ('T10 no payment row is created: no money came in',
    NOT EXISTS (SELECT 1 FROM order_payments WHERE order_id IN (o_pending, o_draft)));
  INSERT INTO pd_results VALUES ('T11 settling does not post a second sale entry',
    NOT EXISTS (SELECT 1 FROM journal_entries WHERE reference_type = 'sale' AND reference_id IN (o_pending, o_draft)));

  r := settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_draft, o_pending], current_date,
    'December payroll', '285741', key_small);
  INSERT INTO pd_results VALUES ('T12 a retry with the same key replays the first result',
    (r->>'idempotent_replay')::boolean AND (r->>'journal_entry_id')::uuid = v_je
    AND (SELECT count(*) FROM payroll_deductions WHERE customer_id = customer) = 1);

  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_big], current_date,
      'December payroll', '285741', key_small);
  EXCEPTION WHEN SQLSTATE '22023' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T13 the same key cannot record a different deduction', v_err = 'idempotency_conflict');

  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_pending], current_date,
      'December payroll', '285741', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE '23514' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T14 an order already deducted cannot be deducted again',
    v_err = 'outstanding_order_changed');

  v_err := NULL;
  BEGIN
    PERFORM settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_big], current_date,
      'December payroll', '285741', key_big);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T15 above 1M a second profile is required', v_err = 'second_approver_required');

  r := settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_big], current_date,
    'December payroll', '285741', key_big, admin_b, '000000');
  INSERT INTO pd_results VALUES ('T16 a wrong second PIN is refused and writes nothing',
    r->>'error' = 'invalid_approver_pin' AND (SELECT status FROM orders WHERE id = o_big) = 'pending_payment');
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id IN (admin_a, admin_b);

  r := settle_outstanding_by_payroll_v1(customer, admin_a, ARRAY[o_big], current_date,
    'December payroll', '285741', key_big, admin_b, '364152');
  INSERT INTO pd_results VALUES ('T17 with the second profile the deduction is recorded and approved',
    (r->>'ok')::boolean
    AND (SELECT approved_by FROM payroll_deductions WHERE idempotency_key = key_big) = admin_b
    AND EXISTS (SELECT 1 FROM audit_logs WHERE action = 'order.payroll_deduction.second_approved'
                 AND actor_id = admin_b AND entity_id = (r->>'deduction_id')::uuid));

  INSERT INTO pd_results VALUES ('T18 each deduction is traced in audit_logs with the caller as actor',
    (SELECT count(*) FROM audit_logs a JOIN payroll_deductions d ON d.id = a.entity_id
      WHERE a.action = 'order.payroll_deduction' AND a.actor_id = admin_a AND d.customer_id = customer) = 2);

  v_err := NULL;
  BEGIN
    PERFORM refund_order_rpc_v16(o_pending,
      (SELECT jsonb_agg(jsonb_build_object('order_item_id', gen_random_uuid(), 'qty', 1))),
      '[{"method":"cash","amount":300000}]', 'Payroll refund attempt', admin_a,
      gen_random_uuid(), admin_a_auth, 'backoffice', NULL);
  EXCEPTION WHEN SQLSTATE '23514' THEN v_err := SQLERRM; END;
  INSERT INTO pd_results VALUES ('T19 a deducted order cannot be refunded in cash',
    v_err = 'outstanding_must_be_fully_settled');

  ctx := get_payroll_deduction_context_v1(customer);
  INSERT INTO pd_results VALUES ('T20 the context shows no unpaid order and two deductions',
    jsonb_array_length(ctx->'open_orders') = 0 AND jsonb_array_length(ctx->'deductions') = 2);

  INSERT INTO pd_results VALUES ('T21 an authenticated session cannot write the deduction tables',
    NOT has_table_privilege('authenticated', 'public.payroll_deductions', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.payroll_deduction_orders', 'UPDATE'));
END $test$;

SELECT ok(passed, name) FROM pd_results ORDER BY name;
SELECT * FROM finish();
ROLLBACK;
