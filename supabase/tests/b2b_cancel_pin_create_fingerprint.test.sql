-- cancel_b2b_order_v7 (PIN + motif exploitable), create_b2b_order_v12 (empreinte
-- de la demande sur rejeu), validate_b2b_credit_limit_v2 (contrôle de droit).
-- Auth simulée via request.jwt.claim.sub (EMP000, SUPER_ADMIN). Fixtures propres.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(24);

SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
UPDATE user_profiles SET pin_hash = hash_pin('112233'), locked_until = NULL, failed_login_attempts = 0
 WHERE employee_code = 'EMP000';

CREATE TEMP TABLE bcf(k text PRIMARY KEY, id uuid, r jsonb);
INSERT INTO bcf(k, id) VALUES ('cat', gen_random_uuid()), ('pa', gen_random_uuid()), ('pb', gen_random_uuid()),
  ('cust', gen_random_uuid()), ('other', gen_random_uuid()), ('ckey', gen_random_uuid()), ('okey', gen_random_uuid()),
  ('lkey', gen_random_uuid()), ('kitchen', gen_random_uuid()), ('kitchen_auth', gen_random_uuid());
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BCF category', 'bcf-' || id::text, 'retail' FROM bcf WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BCF-' || left(id::text, 8), 'BCF product ' || k,
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM bcf WHERE k IN ('pa', 'pb');
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BCF customer ' || k, 'b2b', (SELECT id FROM bcf WHERE k='cat'), NULL FROM bcf WHERE k IN ('cust', 'other');
-- Profil cuisine : ni b2b.read ni b2b.order.create.
INSERT INTO auth.users(id) SELECT id FROM bcf WHERE k='kitchen_auth';
INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active)
SELECT (SELECT id FROM bcf WHERE k='kitchen'), id, 'kitchen', 'BCF-' || left(id::text, 8), 'BCF kitchen', hash_pin('112233'), true
FROM bcf WHERE k='kitchen_auth';

CREATE FUNCTION pg_temp.k(p_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM bcf WHERE k=p_k $$;
CREATE FUNCTION pg_temp.basket(VARIADIC p_lines text[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(jsonb_build_object('product_id', pg_temp.k(split_part(l, ':', 1)), 'quantity', split_part(l, ':', 2)::numeric))
    FROM unnest(p_lines) l $$;

-- Versions et droits.
SELECT ok(to_regprocedure('public.cancel_b2b_order_v6(uuid,text,uuid)') IS NULL
  AND to_regprocedure('public.create_b2b_order_v11(uuid,jsonb,text,date,uuid)') IS NULL
  AND to_regprocedure('public.edit_b2b_order_v4(uuid,jsonb,text,timestamp with time zone,uuid)') IS NULL
  AND to_regprocedure('public.validate_b2b_credit_limit_v1(uuid,numeric)') IS NULL,
  'previous versions are dropped');
SELECT ok((SELECT bool_and(has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'))
  FROM unnest(ARRAY['public.cancel_b2b_order_v7(uuid,text,text,uuid)', 'public.create_b2b_order_v12(uuid,jsonb,text,date,uuid)',
    'public.edit_b2b_order_v5(uuid,jsonb,text,timestamp with time zone,uuid)', 'public.validate_b2b_credit_limit_v2(uuid,numeric)']) f),
  'new versions are executable by authenticated only');
SELECT ok(NOT has_function_privilege('authenticated', 'public._b2b_order_request_fingerprint_v1(uuid,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public._b2b_order_request_fingerprint_v1(uuid,jsonb)', 'EXECUTE'),
  'fingerprint helper is internal');

-- Empreinte : même panier, autre ordre ou lignes scindées = même empreinte.
SELECT is(_b2b_order_request_fingerprint_v1(pg_temp.k('cust'), pg_temp.basket('pa:1', 'pb:2')),
  _b2b_order_request_fingerprint_v1(pg_temp.k('cust'), pg_temp.basket('pb:1.50', 'pa:1', 'pb:0.5')),
  'fingerprint ignores line order and split lines');
SELECT isnt(_b2b_order_request_fingerprint_v1(pg_temp.k('cust'), pg_temp.basket('pa:1', 'pb:2')),
  _b2b_order_request_fingerprint_v1(pg_temp.k('other'), pg_temp.basket('pa:1', 'pb:2')),
  'fingerprint depends on the customer');

-- create_b2b_order_v12 : rejeu.
UPDATE bcf SET r = create_b2b_order_v12(pg_temp.k('cust'), pg_temp.basket('pa:1', 'pb:2'), NULL, NULL, id) WHERE k='ckey';
SELECT ok((SELECT metadata->>'request_fingerprint' IS NOT NULL AND metadata->>'rpc_version' = 'v12-request-fingerprint'
  FROM audit_logs WHERE action='b2b.order.created' AND entity_id=(SELECT (r->>'order_id')::uuid FROM bcf WHERE k='ckey')),
  'creation audit stores the request fingerprint');
SELECT is((create_b2b_order_v12(pg_temp.k('cust'), pg_temp.basket('pb:2', 'pa:1'), NULL, NULL, pg_temp.k('ckey'))->>'order_id')::uuid,
  (SELECT (r->>'order_id')::uuid FROM bcf WHERE k='ckey'), 'same basket in another order replays the order');
SELECT throws_ok(format($$SELECT create_b2b_order_v12(%L, %L::jsonb, NULL, NULL, %L)$$,
  pg_temp.k('cust'), pg_temp.basket('pa:2'), pg_temp.k('ckey')),
  'P0001', 'idempotency_key_reused', 'same key with another basket is refused');
SELECT throws_ok(format($$SELECT create_b2b_order_v12(%L, %L::jsonb, NULL, NULL, %L)$$,
  pg_temp.k('other'), pg_temp.basket('pa:1', 'pb:2'), pg_temp.k('ckey')),
  'P0001', 'idempotency_key_reused', 'same key for another customer is refused');
SELECT is((SELECT count(*) FROM orders WHERE idempotency_key = pg_temp.k('ckey')), 1::bigint, 'only one order exists for the key');
-- Commande antérieure à la v12 : pas d'empreinte, seul le client est vérifié.
UPDATE bcf SET r = create_b2b_order_v12(pg_temp.k('cust'), pg_temp.basket('pa:1'), NULL, NULL, id) WHERE k='lkey';
-- `audit_logs` est en ajout seul : la fixture neutralise le trigger pour cette seule écriture.
SET LOCAL session_replication_role = replica;
UPDATE audit_logs SET metadata = metadata - 'request_fingerprint'
 WHERE action='b2b.order.created' AND entity_id=(SELECT (r->>'order_id')::uuid FROM bcf WHERE k='lkey');
SET LOCAL session_replication_role = origin;
SELECT ok((create_b2b_order_v12(pg_temp.k('cust'), pg_temp.basket('pa:3'), NULL, NULL, pg_temp.k('lkey'))->>'idempotent_replay')::boolean,
  'an order without stored fingerprint still replays for the same customer');

-- validate_b2b_credit_limit_v2.
SELECT ok((validate_b2b_credit_limit_v2(pg_temp.k('cust'), 1000)->>'allowed')::boolean, 'a B2B user can check the credit limit');
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM bcf WHERE k='kitchen_auth'), true);
SELECT throws_ok(format($$SELECT validate_b2b_credit_limit_v2(%L, 1000)$$, pg_temp.k('cust')),
  'P0003', 'permission_denied: b2b.order.create', 'a user without B2B rights cannot read a customer credit position');
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT throws_ok(format($$SELECT validate_b2b_credit_limit_v2(%L, 1000)$$, pg_temp.k('cust')),
  'P0001', 'not_authenticated', 'an anonymous call is refused');
SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);

-- cancel_b2b_order_v7 : commande de test sans clé.
UPDATE bcf SET r = create_b2b_order_v12(pg_temp.k('other'), pg_temp.basket('pa:1'), NULL, NULL, gen_random_uuid()) WHERE k='other';
CREATE FUNCTION pg_temp.ord() RETURNS uuid LANGUAGE sql AS $$ SELECT (r->>'order_id')::uuid FROM bcf WHERE k='other' $$;
SELECT throws_ok(format($$SELECT cancel_b2b_order_v7(%L, 'too short', '112233', gen_random_uuid())$$, pg_temp.ord()),
  'P0001', 'reason_required', 'a reason under 10 characters is refused');
SELECT throws_ok(format($$SELECT cancel_b2b_order_v7(%L, '1234567890', '112233', gen_random_uuid())$$, pg_temp.ord()),
  'P0001', 'reason_required', 'a reason without any letter is refused');
SELECT throws_ok(format($$SELECT cancel_b2b_order_v7(%L, '   short        ', '112233', gen_random_uuid())$$, pg_temp.ord()),
  'P0001', 'reason_required', 'padding does not count toward the reason length');
SELECT throws_ok(format($$SELECT cancel_b2b_order_v7(%L, 'Customer cancelled the order', NULL, gen_random_uuid())$$, pg_temp.ord()),
  'P0001', 'pin_required', 'the manager PIN is required');
SELECT is(cancel_b2b_order_v7(pg_temp.ord(), 'Customer cancelled the order', '000000', gen_random_uuid()),
  '{"ok": false, "error": "invalid_pin"}'::jsonb, 'a wrong PIN is returned, not raised');
SELECT ok((SELECT failed_login_attempts > 0 FROM user_profiles WHERE employee_code='EMP000')
  AND (SELECT status::text = 'b2b_pending' FROM orders WHERE id = pg_temp.ord()),
  'a wrong PIN counts a failed attempt and leaves the order untouched');
UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE employee_code = 'EMP000';
UPDATE bcf SET r = cancel_b2b_order_v7(pg_temp.ord(), '  Customer cancelled the order  ', '112233', id) WHERE k='okey';
SELECT is((SELECT status::text || '/' || void_reason FROM orders WHERE id = pg_temp.ord()),
  'voided/Customer cancelled the order', 'the order is voided with the trimmed reason');
SELECT is((SELECT b2b_current_balance FROM customers WHERE id = pg_temp.k('other')), 0::numeric(14,2),
  'cancelling restores the customer balance');
SELECT ok((SELECT metadata->>'rpc_version' = 'v7-pin' AND metadata->>'reason' = 'Customer cancelled the order'
  FROM audit_logs WHERE action='b2b.order.cancelled' AND entity_id = pg_temp.ord()), 'the cancellation is audited');
SELECT ok((cancel_b2b_order_v7(pg_temp.ord(), 'Customer cancelled the order', '112233', pg_temp.k('okey'))->>'idempotent_replay')::boolean,
  'same key replays the cancellation');

SELECT * FROM finish();
ROLLBACK;
