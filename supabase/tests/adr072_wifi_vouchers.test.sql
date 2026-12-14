-- ADR-072 — réserve de codes Wi-Fi : import idempotent, réservation dès la
-- commande sur place ouverte (caisse ou tablette), même code ensuite jusqu'au ticket payé,
-- rien pour une commande annulée ou vide, réserve vide sans erreur, droits fermés.
-- Fixtures dédiées, transaction annulée.
BEGIN;
SELECT no_plan();

CREATE TEMP TABLE wifi_fixture(name text PRIMARY KEY, profile_id uuid, auth_id uuid);
INSERT INTO wifi_fixture SELECT name, gen_random_uuid(), gen_random_uuid()
FROM unnest(ARRAY['till','waiter','plain']) name;
INSERT INTO auth.users(id) SELECT auth_id FROM wifi_fixture;
INSERT INTO roles(code, name, is_system) VALUES
  ('WIFI_TILL_TEST', 'Wi-Fi till test', false),
  ('WIFI_WAITER_TEST', 'Wi-Fi waiter test', false),
  ('WIFI_PLAIN_TEST', 'Wi-Fi plain test', false);
INSERT INTO role_permissions(role_code, permission_code, is_granted)
VALUES ('WIFI_TILL_TEST', 'payments.process', true),
       ('WIFI_WAITER_TEST', 'sales.create', true);
INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active)
SELECT profile_id, auth_id,
  CASE name WHEN 'till' THEN 'WIFI_TILL_TEST' WHEN 'waiter' THEN 'WIFI_WAITER_TEST' ELSE 'WIFI_PLAIN_TEST' END,
  'WIFI-' || left(profile_id::text, 8), 'Wifi ' || name, hash_pin('285741'), true
FROM wifi_fixture;

CREATE FUNCTION pg_temp.login(p_name text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_uid uuid;
BEGIN
  SELECT auth_id INTO v_uid FROM wifi_fixture WHERE name = p_name;
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
END $$;

-- Une réserve vide au départ : les codes réels du dev ne doivent pas fausser
-- le test. Les lignes existantes sont masquées par une date passée, sans
-- suppression (la transaction est annulée de toute façon).
UPDATE wifi_vouchers SET valid_until = now() - interval '1 day' WHERE order_id IS NULL;

CREATE TEMP TABLE wifi_orders(name text PRIMARY KEY, id uuid);
INSERT INTO orders (order_number, status, subtotal, tax_amount, total, created_via)
VALUES ('WIFI-TEST-PAID-1', 'paid', 100, 0, 100, 'tablet'),
       ('WIFI-TEST-PAID-2', 'paid', 100, 0, 100, 'tablet'),
       ('WIFI-TEST-PAID-3', 'paid', 100, 0, 100, 'tablet'),
       ('WIFI-TEST-DRAFT', 'draft', 100, 0, 100, 'tablet'),
       ('WIFI-TEST-EMPTY', 'draft', 0, 0, 0, 'tablet'),
       ('WIFI-TEST-B2B', 'b2b_pending', 100, 0, 100, 'tablet');
INSERT INTO orders (order_number, status, subtotal, tax_amount, total, created_via, order_type)
VALUES ('WIFI-TEST-TAKEOUT', 'paid', 100, 0, 100, 'tablet', 'take_out');
INSERT INTO wifi_orders SELECT
  CASE order_number WHEN 'WIFI-TEST-PAID-1' THEN 'paid1' WHEN 'WIFI-TEST-PAID-2' THEN 'paid2'
    WHEN 'WIFI-TEST-PAID-3' THEN 'paid3' WHEN 'WIFI-TEST-EMPTY' THEN 'empty'
    WHEN 'WIFI-TEST-B2B' THEN 'b2b' WHEN 'WIFI-TEST-TAKEOUT' THEN 'takeout' ELSE 'draft' END, id
FROM orders WHERE order_number LIKE 'WIFI-TEST-%';
-- La commande ouverte a un article ; « empty » n'en a qu'un, annulé.
INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity, line_total,
                         is_cancelled, cancelled_at, cancelled_reason, cancelled_by)
SELECT o.id, (SELECT id FROM products WHERE is_active LIMIT 1), 'Wi-Fi test', 100, 1, 100,
       o.name = 'empty',
       CASE WHEN o.name = 'empty' THEN now() END,
       CASE WHEN o.name = 'empty' THEN 'test wifi' END,
       CASE WHEN o.name = 'empty' THEN (SELECT profile_id FROM wifi_fixture WHERE name = 'till') END
  FROM wifi_orders o WHERE o.name IN ('draft', 'empty');
CREATE FUNCTION pg_temp.ord(p_name text) RETURNS uuid LANGUAGE sql AS
$$ SELECT id FROM wifi_orders WHERE name = p_name $$;

-- Droits.
SELECT ok(NOT has_table_privilege('anon', 'public.wifi_vouchers', 'SELECT'), 'anon ne lit pas la réserve');
SELECT ok(NOT has_table_privilege('authenticated', 'public.wifi_vouchers', 'SELECT'), 'authenticated ne lit pas la réserve');
SELECT ok(NOT has_table_privilege('authenticated', 'public.wifi_vouchers', 'UPDATE'), 'authenticated ne modifie pas la réserve');
SELECT ok(NOT has_function_privilege('anon', 'public.claim_wifi_voucher_v1(uuid)', 'EXECUTE'), 'anon ne réserve pas');
SELECT ok(has_function_privilege('authenticated', 'public.claim_wifi_voucher_v1(uuid)', 'EXECUTE'), 'authenticated peut appeler la réservation');
SELECT ok(NOT has_function_privilege('authenticated', 'public.import_wifi_vouchers_v1(text,text,timestamptz,text[])', 'EXECUTE'), 'authenticated n''importe pas');
SELECT ok(NOT has_function_privilege('anon', 'public.import_wifi_vouchers_v1(text,text,timestamptz,text[])', 'EXECUTE'), 'anon n''importe pas');
SELECT ok(has_function_privilege('service_role', 'public.import_wifi_vouchers_v1(text,text,timestamptz,text[])', 'EXECUTE'), 'service_role importe');

-- Import : doublons ignorés, relecture sans effet, lot périmé refusé.
SELECT is(import_wifi_vouchers_v1('test-a', 'the breakery', now() + interval '6 hours',
  ARRAY['WTEST01', 'WTEST02', 'WTEST04', 'WTEST01']), 3, 'import : trois codes distincts ajoutés');
SELECT is(import_wifi_vouchers_v1('test-a', 'the breakery', now() + interval '6 hours',
  ARRAY['WTEST01', 'WTEST02']), 0, 'import relu : rien n''est ajouté');
SELECT throws_ok($$ SELECT import_wifi_vouchers_v1('test-b', 'the breakery', now() - interval '1 minute', ARRAY['WTEST09']) $$,
  '22023', 'wifi_batch_expired', 'import d''un lot périmé refusé');
SELECT throws_ok($$ SELECT import_wifi_vouchers_v1('test-b', 'the breakery', now() + interval '1 hour', ARRAY['bad code']) $$,
  '23514', NULL, 'code au mauvais format refusé');

-- Les codes du lot ont la même échéance : l'ordre d'arrivée (id) départage,
-- et l'import ne garantit pas l'ordre des lignes. Le test lit donc l'ordre attendu.
CREATE TEMP TABLE wifi_expected AS
  SELECT code, row_number() OVER (ORDER BY valid_until, id) AS rang
    FROM wifi_vouchers WHERE code IN ('WTEST01', 'WTEST02', 'WTEST04');

-- Droits d'appel.
SELECT pg_temp.login('plain');
SELECT throws_ok(format('SELECT claim_wifi_voucher_v1(%L)', pg_temp.ord('paid1')),
  'P0003', 'permission_denied: payments.process', 'sans droit caisse ni tablette : refus');

-- Avant paiement : la commande ouverte reçoit son code, gardé jusqu'au ticket payé.
SELECT pg_temp.login('till');
SELECT throws_ok(format('SELECT claim_wifi_voucher_v1(%L)', gen_random_uuid()),
  'P0002', 'order_not_found', 'commande inconnue : refus');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('empty')), NULL, 'commande ouverte sans article : aucun code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('b2b')), NULL, 'commande B2B : aucun code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('takeout')), NULL, 'vente à emporter : aucun code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('draft'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 1), 'commande ouverte : le code le plus ancien');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('draft'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 1), 'réimpression avant paiement : le même code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('draft'))->>'ssid', 'the breakery', 'le réseau est rendu avec le code');
UPDATE orders SET status = 'paid' WHERE id = pg_temp.ord('draft');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('draft'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 1), 'ticket payé : le code donné avant paiement');

-- Vente payée à la caisse, puis tablette serveur (sales.create).
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid1'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 2), 'vente payée : le code suivant');
SELECT pg_temp.login('waiter');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid2'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 3), 'tablette serveur : un code aussi');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid3')), NULL, 'réserve vide : NULL, sans erreur');

-- Un code qui expire dans moins de 15 minutes n'est plus donné.
SELECT is(import_wifi_vouchers_v1('test-c', 'the breakery', now() + interval '10 minutes', ARRAY['WTEST03']), 1,
  'code proche de l''expiration importé');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid3')), NULL, 'code à moins de 15 minutes : non donné');

-- Commande annulée : son code n'est plus rendu.
UPDATE orders SET status = 'voided', voided_at = now(), void_reason = 'test wifi',
       voided_by = (SELECT profile_id FROM wifi_fixture WHERE name = 'till')
 WHERE id = pg_temp.ord('paid1');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid1')), NULL, 'commande annulée : aucun code rendu');

SELECT is((SELECT w.order_id FROM wifi_vouchers w JOIN wifi_expected e USING (code) WHERE e.rang = 1),
  pg_temp.ord('draft'), 'le code reste lié à sa commande');
SELECT ok((SELECT w.claimed_at IS NOT NULL FROM wifi_vouchers w JOIN wifi_expected e USING (code) WHERE e.rang = 1),
  'la réservation est datée');

SELECT * FROM finish();
ROLLBACK;
