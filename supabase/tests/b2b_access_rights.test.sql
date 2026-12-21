-- Lot C : lecture des règlements B2B réservée à b2b.read, plus d'écriture
-- directe sur orders/order_items, get_b2b_invoice_v4 exige b2b.read.
-- Sessions PIN simulées (fixture de helpers/pin_session.sql recopiée : le test
-- doit aussi tourner sans \ir). Tout disparaît avec le ROLLBACK.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(16);

CREATE OR REPLACE FUNCTION pg_temp.authenticate_pin(p_auth_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_profile uuid;
  v_session uuid := gen_random_uuid();
  v_permissions text[];
BEGIN
  SELECT id INTO STRICT v_profile FROM public.user_profiles
  WHERE auth_user_id = p_auth_user_id AND is_active AND deleted_at IS NULL;
  SELECT COALESCE(array_agg(code ORDER BY code), ARRAY[]::text[])
  INTO v_permissions FROM public.permissions
  WHERE public.has_permission(p_auth_user_id, code);
  INSERT INTO public.user_sessions(id, user_id, session_token_hash, device_type,
    permissions_snapshot, session_timeout_minutes, created_at, last_activity_at)
  VALUES (v_session, v_profile, 'pgtap-' || v_session, 'pos',
    v_permissions, 30, now(), now());
  PERFORM set_config('request.jwt.claim.sub', p_auth_user_id::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_auth_user_id, 'role', 'authenticated', 'session_id', v_session,
    'app_metadata', jsonb_build_object('provider', 'pin'),
    'exp', extract(epoch FROM now() + interval '1 hour'))::text, true);
  IF NOT public.request_has_active_pin_session_v1() THEN
    RAISE EXCEPTION 'invalid_pin_session_fixture';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION pg_temp.authenticate_pin(uuid) FROM PUBLIC, anon, authenticated;

CREATE TEMP TABLE bar(k text PRIMARY KEY, id uuid, r jsonb);
GRANT SELECT ON bar TO authenticated;
INSERT INTO bar(k, id) VALUES ('cat', gen_random_uuid()), ('product', gen_random_uuid()), ('cust', gen_random_uuid()),
  ('cashier', gen_random_uuid()), ('cashier_auth', gen_random_uuid()), ('manager', gen_random_uuid()), ('manager_auth', gen_random_uuid());
INSERT INTO auth.users(id) SELECT id FROM bar WHERE k IN ('cashier_auth', 'manager_auth');
-- Caissier : b2b.order.create sans b2b.read ; manager : b2b.read.
INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active)
SELECT (SELECT id FROM bar WHERE k = split_part(a.k, '_', 1)), a.id, upper(split_part(a.k, '_', 1)),
  'BAR-' || left(a.id::text, 8), 'BAR ' || split_part(a.k, '_', 1), 'invalid-test-hash', true
FROM bar a WHERE a.k IN ('cashier_auth', 'manager_auth');
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BAR category', 'bar-' || id::text, 'retail' FROM bar WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BAR-' || left(id::text, 8), 'BAR product',
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM bar WHERE k='product';
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BAR customer', 'b2b', (SELECT id FROM bar WHERE k='cat'), NULL FROM bar WHERE k='cust';

-- Commande et règlement créés par EMP000 (SUPER_ADMIN).
SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
INSERT INTO bar(k, id)
SELECT 'order', (create_b2b_order_v12((SELECT id FROM bar WHERE k='cust'), jsonb_build_array(jsonb_build_object(
  'product_id', (SELECT id FROM bar WHERE k='product'), 'quantity', 1)), NULL, NULL, gen_random_uuid())->>'order_id')::uuid;
UPDATE bar SET r = record_b2b_payment_v8(id, 40000, 'cash', NULL, now(), NULL, gen_random_uuid(),
  ARRAY[(SELECT id FROM bar WHERE k='order')]) WHERE k='cust';

-- Catalogue des droits.
SELECT ok(NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_payments' AND policyname='auth_read')
  AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_payment_allocations' AND policyname='b2b_alloc_auth_read'),
  'the open read policies are gone');
SELECT ok((SELECT qual FROM pg_policies WHERE tablename='b2b_payments' AND policyname='b2b_payments_read') ~ 'b2b\.read'
  AND (SELECT qual FROM pg_policies WHERE tablename='b2b_payment_allocations' AND policyname='b2b_payment_allocations_read') ~ 'b2b\.read',
  'payment and allocation reads require b2b.read');
SELECT ok(EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_payments' AND policyname='pin_session_required' AND permissive='RESTRICTIVE')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_payment_allocations' AND policyname='pin_session_required' AND permissive='RESTRICTIVE'),
  'the PIN session guard stays in place');
SELECT ok(NOT has_table_privilege('authenticated', 'public.orders', 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES')
  AND NOT has_table_privilege('authenticated', 'public.order_items', 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES')
  AND NOT has_table_privilege('anon', 'public.orders', 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES')
  AND NOT has_table_privilege('anon', 'public.order_items', 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER, MAINTAIN, REFERENCES'),
  'no direct write, maintenance or reference privilege on orders and order lines');
SELECT ok(to_regprocedure('public.get_b2b_invoice_v3(uuid)') IS NULL
  AND has_function_privilege('authenticated', 'public.get_b2b_invoice_v4(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.get_b2b_invoice_v4(uuid)', 'EXECUTE'),
  'get_b2b_invoice v3 dropped; v4 executable by authenticated only');

-- Caissier : rien.
SELECT pg_temp.authenticate_pin((SELECT id FROM bar WHERE k='cashier_auth'));
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM b2b_payments WHERE customer_id=(SELECT id FROM bar WHERE k='cust')), 0::bigint,
  'a user without b2b.read sees no payment');
SELECT is((SELECT count(*) FROM b2b_payment_allocations WHERE invoice_id=(SELECT id FROM bar WHERE k='order')), 0::bigint,
  'a user without b2b.read sees no allocation');
SELECT throws_ok(format($$SELECT get_b2b_invoice_v4(%L)$$, (SELECT id FROM bar WHERE k='order')),
  'P0003', 'permission_denied: b2b.read', 'a user without b2b.read cannot open an invoice');
SELECT throws_ok(format($$UPDATE orders SET notes = 'x' WHERE id = %L$$, (SELECT id FROM bar WHERE k='order')),
  '42501', NULL, 'a direct order update is refused');
SELECT throws_ok(format($$DELETE FROM order_items WHERE order_id = %L$$, (SELECT id FROM bar WHERE k='order')),
  '42501', NULL, 'a direct order line delete is refused');
RESET ROLE;

-- Manager : lecture ouverte.
SELECT pg_temp.authenticate_pin((SELECT id FROM bar WHERE k='manager_auth'));
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM b2b_payments WHERE customer_id=(SELECT id FROM bar WHERE k='cust')), 1::bigint,
  'b2b.read shows the payment');
SELECT is((SELECT amount_applied FROM b2b_payment_allocations WHERE invoice_id=(SELECT id FROM bar WHERE k='order')), 40000::numeric,
  'b2b.read shows the allocation');
SELECT is((SELECT amount_paid FROM view_b2b_invoices WHERE invoice_id=(SELECT id FROM bar WHERE k='order')), 40000::numeric,
  'the invoice view shows the amount paid');
SELECT is(get_b2b_invoice_v4((SELECT id FROM bar WHERE k='order'))#>>'{invoice,order_number}',
  (SELECT order_number FROM orders WHERE id=(SELECT id FROM bar WHERE k='order')),
  'b2b.read opens the invoice');
RESET ROLE;

-- Sans session PIN : rien, même avec b2b.read.
SELECT set_config('request.jwt.claims', '', true);
SET LOCAL ROLE authenticated;
SELECT is((SELECT count(*) FROM b2b_payments WHERE customer_id=(SELECT id FROM bar WHERE k='cust')), 0::bigint,
  'without a PIN session no payment is visible');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT throws_ok($$SELECT get_b2b_invoice_v4(gen_random_uuid())$$ , 'P0001', 'not_authenticated',
  'an anonymous invoice request is refused');

SELECT * FROM finish();
ROLLBACK;
