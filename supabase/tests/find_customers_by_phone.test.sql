-- supabase/tests/find_customers_by_phone.test.sql
-- ADR-064 décision 6 — find_customers_by_phone_v2 : numéro exact, chiffres
-- seuls, préfixes indonésiens équivalents (0062 compris), 8 chiffres nationaux
-- au moins (« 08123456 » n'en a que 7), supprimés
-- exclus, anon refusé. Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
SELECT plan(13);

DO $$
DECLARE
  v_auth UUID; v_a UUID; v_b UUID; v_del UUID;
BEGIN
  -- ORDER BY employee_code : un LIMIT 1 sans ordre rend la suite intermittente.
  SELECT up.auth_user_id INTO v_auth
    FROM user_profiles up
   WHERE up.deleted_at IS NULL AND up.is_active AND up.auth_user_id IS NOT NULL
     AND has_permission(up.auth_user_id, 'pos.sale.create')
   ORDER BY up.employee_code LIMIT 1;
  IF v_auth IS NULL THEN
    RAISE EXCEPTION 'Aucun profil actif porteur de pos.sale.create';
  END IF;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);

  -- Numéro improbable pour ne croiser aucun client de la base dev.
  INSERT INTO customers (name, phone, customer_type)
    VALUES ('ADR064 Phone Alpha', '+62 899-0064-1122', 'retail') RETURNING id INTO v_a;
  INSERT INTO customers (name, phone, customer_type)
    VALUES ('ADR064 Phone Beta', '0899 0064 1122', 'retail') RETURNING id INTO v_b;
  INSERT INTO customers (name, phone, customer_type, deleted_at)
    VALUES ('ADR064 Phone Deleted', '6289900641122', 'retail', now()) RETURNING id INTO v_del;
  PERFORM set_config('breakery.v_a', v_a::text, true);
  PERFORM set_config('breakery.v_b', v_b::text, true);
  PERFORM set_config('breakery.v_del', v_del::text, true);
END $$;

-- T1-T3 : les trois écritures du même numéro trouvent les deux clients actifs.
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('089900641122')), 2,
  'T1 local 0… format matches both active customers');
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('6289900641122')), 2,
  'T2 62… format matches both active customers');
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('+62 899-0064-1122')), 2,
  'T3 +62 with separators matches both active customers');

-- T3b : le préfixe international 0062 désigne le même numéro.
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('0062 899 0064 1122')), 2,
  'T3b 0062 international prefix matches both active customers');
SELECT is(public._phone_national_digits_v2('0062 812-3456-7890'), '81234567890',
  'T3c helper strips 00 then 62, like phoneNationalDigits on the POS');

-- T4 : le client supprimé n'apparaît jamais.
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('089900641122')
            WHERE id = current_setting('breakery.v_del')::uuid), 0,
  'T4 deleted customer is excluded');

-- T5 : correspondance EXACTE — un fragment ou un numéro plus long ne trouve rien.
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('08990064112')), 0,
  'T5a a prefix of the number does not match');
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('0899006411223')), 0,
  'T5b a longer number does not match');

-- T6 : moins de 8 chiffres nationaux → aucun résultat, sans erreur.
SELECT is((SELECT count(*)::int FROM find_customers_by_phone_v2('0899006')), 0,
  'T6 short input returns no row');
SELECT is(length(public._phone_national_digits_v2('08123456')), 7,
  'T6b 08123456 has only 7 national digits (the POS refuses it before sending)');

-- T7 : la ligne porte la forme de search_customers_v4 (catégorie, avoir).
SELECT is((SELECT bool_and(r.name LIKE 'ADR064 Phone %' AND r.store_credit_balance IS NOT NULL)
             FROM find_customers_by_phone_v2('089900641122') r), true,
  'T7 rows carry the search_customers_v4 shape');

-- T8 : anon n'a pas EXECUTE (ni direct, ni via PUBLIC), ni sur le helper.
SELECT is(
  has_function_privilege('anon', 'public.find_customers_by_phone_v2(text)', 'EXECUTE')
  OR has_function_privilege('anon', 'public._phone_national_digits_v2(text)', 'EXECUTE'),
  false, 'T8 anon cannot execute find_customers_by_phone_v2 nor its helper');

-- T9 : sans auth.uid(), refus 42501.
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claims', '{}', true);
SELECT throws_ok($$ SELECT * FROM find_customers_by_phone_v2('089900641122') $$,
  '42501', NULL, 'T9 unauthenticated caller is rejected');

SELECT * FROM finish();
ROLLBACK;
