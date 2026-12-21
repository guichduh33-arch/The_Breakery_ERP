-- supabase/tests/antifraud_lot4_second_profil.test.sql
--
-- Lot antifraude 4, second profil (2026-12-05) — migration 20261205000009.
--   ADR-055 règle 6 : au-dessus de 1 000 000 IDR, une écriture manuelle, un
--   dépôt bancaire depuis la caisse ou le coffre et le passage en perte d'une
--   créance B2B exigent un second profil distinct, actif, porteur de la même
--   permission, dont le PIN est vérifié avec verrouillage.
-- Autonome (aucun helper) : exécutable via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(22);
CREATE TEMP TABLE lot4s_results (name text, passed boolean);

DO $test$
DECLARE
  manager_auth uuid := '00000000-0000-0000-0000-000000000004';
  manager_profile uuid;
  admin_a_auth uuid := gen_random_uuid(); admin_a uuid := gen_random_uuid();
  admin_b_auth uuid := gen_random_uuid(); admin_b uuid := gen_random_uuid();
  customer uuid := gen_random_uuid();
  acc_dr uuid; acc_cr uuid;
  big_lines jsonb; small_lines jsonb;
  envelope jsonb; v_err text; v_attempts int; v_count int;
BEGIN
  SELECT id INTO manager_profile FROM user_profiles WHERE auth_user_id = manager_auth AND deleted_at IS NULL;
  IF manager_profile IS NULL THEN RAISE EXCEPTION 'Missing seeded manager profile'; END IF;
  UPDATE user_profiles SET pin_hash = extensions.crypt('285741', extensions.gen_salt('bf')),
         failed_login_attempts = 0, locked_until = NULL WHERE id = manager_profile;

  INSERT INTO auth.users(id) VALUES (admin_a_auth), (admin_b_auth);
  INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active) VALUES
    (admin_a, admin_a_auth, 'ADMIN', 'L4S-A-' || left(admin_a::text, 6), 'Lot4 second admin A',
      extensions.crypt('285741', extensions.gen_salt('bf')), true),
    (admin_b, admin_b_auth, 'ADMIN', 'L4S-B-' || left(admin_b::text, 6), 'Lot4 second admin B',
      extensions.crypt('364152', extensions.gen_salt('bf')), true);

  SELECT id INTO acc_dr FROM accounts WHERE code = '1112';
  SELECT id INTO acc_cr FROM accounts WHERE code = '1110';
  big_lines := jsonb_build_array(
    jsonb_build_object('account_id', acc_dr, 'debit', 2000000, 'credit', 0, 'description', 'Lot4 big'),
    jsonb_build_object('account_id', acc_cr, 'debit', 0, 'credit', 2000000, 'description', 'Lot4 big'));
  small_lines := jsonb_build_array(
    jsonb_build_object('account_id', acc_dr, 'debit', 500000, 'credit', 0, 'description', 'Lot4 small'),
    jsonb_build_object('account_id', acc_cr, 'debit', 0, 'credit', 500000, 'description', 'Lot4 small'));

  -- Écriture manuelle (permission ADMIN / SUPER_ADMIN).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_a_auth)::text, true);
  v_err := NULL;
  BEGIN
    PERFORM create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T01 a manual entry above 1M needs a second profile',
    v_err = 'second_approver_required');

  v_err := NULL;
  BEGIN
    PERFORM create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741', admin_a, '285741');
  EXCEPTION WHEN SQLSTATE 'P0003' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T02 the caller cannot approve his own entry',
    v_err = 'second_approver_same_profile');

  v_err := NULL;
  BEGIN
    PERFORM create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741', manager_profile, '285741');
  EXCEPTION WHEN SQLSTATE 'P0003' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T03 an approver without the permission is refused',
    v_err = 'second_approver_not_allowed');

  SELECT count(*) INTO v_count FROM journal_entries WHERE description = 'Lot4 big JE';
  envelope := create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741', admin_b, '000000');
  SELECT failed_login_attempts INTO v_attempts FROM user_profiles WHERE id = admin_b;
  INSERT INTO lot4s_results VALUES ('T04 a wrong approver PIN returns invalid_approver_pin and counts one failure',
    envelope->>'error' = 'invalid_approver_pin' AND v_attempts = 1
    AND (SELECT count(*) FROM journal_entries WHERE description = 'Lot4 big JE') = v_count);
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = admin_b;

  envelope := create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741', admin_b, '364152');
  INSERT INTO lot4s_results VALUES ('T05 a valid second profile posts the entry and is traced',
    envelope ? 'je_id'
    AND EXISTS (SELECT 1 FROM audit_logs WHERE action = 'accounting.je.second_approved'
                  AND entity_id = (envelope->>'je_id')::uuid AND actor_id = admin_a
                  AND (metadata->>'second_approver_id')::uuid = admin_b));

  envelope := create_manual_je_v3('Lot4 small JE', CURRENT_DATE, small_lines, '285741');
  INSERT INTO lot4s_results VALUES ('T06 a manual entry under the threshold needs no second profile',
    envelope ? 'je_id');

  -- Le PIN de l'appelant passe avant celui du second profil.
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id IN (admin_a, admin_b);
  envelope := create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '000000', admin_b, '000000');
  INSERT INTO lot4s_results VALUES ('T20 a wrong caller PIN is refused before the approver PIN is tried',
    envelope->>'error' = 'invalid_pin'
    AND (SELECT failed_login_attempts FROM user_profiles WHERE id = admin_b) = 0);
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = admin_a;

  -- Un second profil verrouillé est refusé.
  UPDATE user_profiles SET locked_until = now() + interval '1 hour' WHERE id = admin_b;
  v_err := NULL;
  BEGIN
    PERFORM create_manual_je_v3('Lot4 big JE', CURRENT_DATE, big_lines, '285741', admin_b, '364152');
  EXCEPTION WHEN SQLSTATE 'P0004' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T21 a locked second profile cannot approve',
    v_err LIKE 'account_locked%');
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = admin_b;

  -- Dépôts bancaires (permission accounting.cash.write : le manager y a droit).
  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager_auth)::text, true);
  v_err := NULL;
  BEGIN
    PERFORM record_cash_wallet_movement_v4('bank_deposit', 1500000, CURRENT_DATE, 'Lot4 deposit', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T07 a till bank deposit above 1M needs a second profile',
    v_err = 'second_approver_required');

  envelope := record_cash_wallet_movement_v4('safe_bank_deposit', 1500000, CURRENT_DATE, 'Lot4 safe deposit',
                                             gen_random_uuid(), NULL, admin_b, '364152');
  INSERT INTO lot4s_results VALUES ('T08 a safe bank deposit with a second profile posts and is traced',
    envelope ? 'je_id'
    AND EXISTS (SELECT 1 FROM audit_logs WHERE action = 'cash.wallet_movement'
                  AND entity_id = (envelope->>'je_id')::uuid
                  AND (metadata->>'second_approver_id')::uuid = admin_b));

  envelope := record_cash_wallet_movement_v4('undepo_to_petty', 1500000, CURRENT_DATE, 'Lot4 petty', gen_random_uuid());
  INSERT INTO lot4s_results VALUES ('T09 a transfer that is not a bank deposit needs no second profile',
    envelope ? 'je_id' AND NOT (envelope ? 'error'));

  envelope := record_cash_wallet_movement_v4('bank_deposit', 1000000, CURRENT_DATE, 'Lot4 limit', gen_random_uuid());
  INSERT INTO lot4s_results VALUES ('T10 a deposit of exactly 1M needs no second profile',
    envelope ? 'je_id');

  envelope := record_cash_wallet_movement_v4('bank_deposit', 1500000, CURRENT_DATE, 'Lot4 bad approver',
                                             gen_random_uuid(), NULL, admin_b, '000000');
  INSERT INTO lot4s_results VALUES ('T22 a wrong approver PIN on a deposit is returned and counted',
    envelope->>'error' = 'invalid_approver_pin'
    AND (SELECT failed_login_attempts FROM user_profiles WHERE id = admin_b) = 1);
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = admin_b;

  -- Passage en perte B2B (permission b2b.balance.adjust).
  INSERT INTO customers(id, name, customer_type, b2b_current_balance)
    VALUES (customer, 'Lot4 second B2B customer', 'b2b', 3000000);
  -- adjust v5 : une baisse s'impute sur les factures ouvertes du client.
  INSERT INTO orders(id, order_number, order_type, status, customer_id, subtotal, tax_amount, total)
    VALUES (gen_random_uuid(), 'L4S-' || left(gen_random_uuid()::text, 8), 'b2b', 'b2b_pending', customer, 3000000, 0, 3000000);
  v_err := NULL;
  BEGIN
    PERFORM adjust_b2b_balance_v5(customer, -1500000, 'Lot4 write-off', '285741', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T11 a B2B write-off above 1M needs a second profile',
    v_err = 'second_approver_required'
    AND (SELECT b2b_current_balance FROM customers WHERE id = customer) = 3000000);

  envelope := adjust_b2b_balance_v5(customer, -1500000, 'Lot4 write-off', '285741', gen_random_uuid(), admin_b, '364152');
  INSERT INTO lot4s_results VALUES ('T12 a B2B write-off with a second profile posts and is traced',
    (envelope->>'balance_after')::numeric = 1500000
    AND EXISTS (SELECT 1 FROM audit_logs WHERE action = 'b2b.balance.adjusted' AND entity_id = customer
                  AND (metadata->>'second_approver_id')::uuid = admin_b));

  -- Revue 2026-12-16 B1 : une hausse est refusée quel que soit le montant (passer par une commande B2B).
  v_err := NULL;
  BEGIN
    PERFORM adjust_b2b_balance_v5(customer, 1500000, 'Lot4 recovery', '285741', gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN v_err := SQLERRM; END;
  INSERT INTO lot4s_results VALUES ('T13 a positive B2B adjustment is refused',
    v_err = 'adjustment_increase_not_supported'
    AND (SELECT b2b_current_balance FROM customers WHERE id = customer) = 1500000);

  -- Liste des seconds profils.
  INSERT INTO lot4s_results VALUES ('T14 the approver list excludes the caller and keeps permitted profiles',
    EXISTS (SELECT 1 FROM list_second_approvers_v1('b2b.balance.adjust') WHERE id = admin_b)
    AND NOT EXISTS (SELECT 1 FROM list_second_approvers_v1('b2b.balance.adjust') WHERE id = manager_profile));
  INSERT INTO lot4s_results VALUES ('T15 the manual entry approver list excludes a manager',
    (SELECT set_config('request.jwt.claims', json_build_object('sub', admin_a_auth)::text, true)) IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM list_second_approvers_v1('accounting.je.create_manual') WHERE id = manager_profile)
    AND EXISTS (SELECT 1 FROM list_second_approvers_v1('accounting.je.create_manual') WHERE id = admin_b));
END
$test$;

SELECT ok(passed, name) FROM lot4s_results ORDER BY name;

SELECT ok(to_regprocedure('public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text)') IS NULL
  AND to_regprocedure('public.adjust_b2b_balance_v3(uuid, numeric, text, text, uuid)') IS NULL,
  'T16 previous versions are dropped');
SELECT ok(NOT has_function_privilege('authenticated', 'public.create_manual_je_v2(text, date, jsonb, text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._verify_second_approver_v1(uuid, uuid, text, text)', 'EXECUTE'),
  'T17 the internal entry engine and the approver check are closed to the app');
SELECT ok(NOT bool_or(has_function_privilege('anon', f, 'EXECUTE') OR has_function_privilege('public', f, 'EXECUTE')),
  'T18 anon and PUBLIC cannot execute the new versions')
  FROM unnest(ARRAY['public.create_manual_je_v3(text, date, jsonb, text, uuid, text)',
    'public.record_cash_wallet_movement_v4(text, numeric, date, text, uuid, text, uuid, text)',
    'public.adjust_b2b_balance_v5(uuid, numeric, text, text, uuid, uuid, text)',
    'public.list_second_approvers_v1(text)', 'public._verify_second_approver_v1(uuid, uuid, text, text)']) f;
SELECT ok(bool_and(has_function_privilege('authenticated', f, 'EXECUTE')),
  'T19 authenticated can execute the public new versions')
  FROM unnest(ARRAY['public.create_manual_je_v3(text, date, jsonb, text, uuid, text)',
    'public.record_cash_wallet_movement_v4(text, numeric, date, text, uuid, text, uuid, text)',
    'public.adjust_b2b_balance_v5(uuid, numeric, text, text, uuid, uuid, text)',
    'public.list_second_approvers_v1(text)']) f;

SELECT * FROM finish();
ROLLBACK;
