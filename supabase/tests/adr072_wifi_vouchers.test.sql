-- ADR-072 — réserve de codes Wi-Fi : import idempotent, réservation par vente
-- payée, même code à la réimpression, réserve vide sans erreur, droits fermés.
-- Fixtures dédiées, transaction annulée.
BEGIN;
SELECT no_plan();

CREATE TEMP TABLE wifi_fixture(name text PRIMARY KEY, profile_id uuid, auth_id uuid);
INSERT INTO wifi_fixture SELECT name, gen_random_uuid(), gen_random_uuid()
FROM unnest(ARRAY['till','plain']) name;
INSERT INTO auth.users(id) SELECT auth_id FROM wifi_fixture;
INSERT INTO roles(code, name, is_system) VALUES
  ('WIFI_TILL_TEST', 'Wi-Fi till test', false),
  ('WIFI_PLAIN_TEST', 'Wi-Fi plain test', false);
INSERT INTO role_permissions(role_code, permission_code, is_granted)
VALUES ('WIFI_TILL_TEST', 'payments.process', true);
INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active)
SELECT profile_id, auth_id,
  CASE name WHEN 'till' THEN 'WIFI_TILL_TEST' ELSE 'WIFI_PLAIN_TEST' END,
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
       ('WIFI-TEST-DRAFT', 'draft', 100, 0, 100, 'tablet');
INSERT INTO wifi_orders SELECT
  CASE order_number WHEN 'WIFI-TEST-PAID-1' THEN 'paid1' WHEN 'WIFI-TEST-PAID-2' THEN 'paid2'
    WHEN 'WIFI-TEST-PAID-3' THEN 'paid3' ELSE 'draft' END, id
FROM orders WHERE order_number LIKE 'WIFI-TEST-%';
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
  ARRAY['WTEST01', 'WTEST02', 'WTEST01']), 2, 'import : deux codes distincts ajoutés');
SELECT is(import_wifi_vouchers_v1('test-a', 'the breakery', now() + interval '6 hours',
  ARRAY['WTEST01', 'WTEST02']), 0, 'import relu : rien n''est ajouté');
SELECT throws_ok($$ SELECT import_wifi_vouchers_v1('test-b', 'the breakery', now() - interval '1 minute', ARRAY['WTEST09']) $$,
  '22023', 'wifi_batch_expired', 'import d''un lot périmé refusé');
SELECT throws_ok($$ SELECT import_wifi_vouchers_v1('test-b', 'the breakery', now() + interval '1 hour', ARRAY['bad code']) $$,
  '23514', NULL, 'code au mauvais format refusé');

-- Réservation.
SELECT pg_temp.login('plain');
SELECT throws_ok(format('SELECT claim_wifi_voucher_v1(%L)', pg_temp.ord('paid1')),
  'P0003', 'permission_denied: payments.process', 'sans payments.process : refus');

SELECT pg_temp.login('till');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('draft')), NULL, 'vente non payée : aucun code');
SELECT throws_ok(format('SELECT claim_wifi_voucher_v1(%L)', gen_random_uuid()),
  'P0002', 'order_not_found', 'vente inconnue : refus');

-- Les deux codes du lot ont la même échéance : l'ordre d'arrivée (id) départage,
-- et l'import ne garantit pas l'ordre des lignes. Le test lit donc l'ordre attendu.
CREATE TEMP TABLE wifi_expected AS
  SELECT code, row_number() OVER (ORDER BY valid_until, id) AS rang
    FROM wifi_vouchers WHERE code IN ('WTEST01', 'WTEST02');

SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid1'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 1), 'première vente : le code le plus ancien');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid1'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 1), 'réimpression : le même code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid1'))->>'ssid', 'the breakery', 'le réseau est rendu avec le code');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid2'))->>'code',
  (SELECT code FROM wifi_expected WHERE rang = 2), 'deuxième vente : le code suivant');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid3')), NULL, 'réserve vide : NULL, sans erreur');

-- Un code qui expire dans moins de 15 minutes n'est plus donné.
SELECT is(import_wifi_vouchers_v1('test-c', 'the breakery', now() + interval '10 minutes', ARRAY['WTEST03']), 1,
  'code proche de l''expiration importé');
SELECT is(claim_wifi_voucher_v1(pg_temp.ord('paid3')), NULL, 'code à moins de 15 minutes : non donné');

SELECT is((SELECT w.order_id FROM wifi_vouchers w JOIN wifi_expected e USING (code) WHERE e.rang = 1),
  pg_temp.ord('paid1'), 'le code reste lié à sa vente');
SELECT ok((SELECT w.claimed_at IS NOT NULL FROM wifi_vouchers w JOIN wifi_expected e USING (code) WHERE e.rang = 1),
  'la réservation est datée');

SELECT * FROM finish();
ROLLBACK;
