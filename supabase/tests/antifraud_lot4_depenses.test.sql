-- supabase/tests/antifraud_lot4_depenses.test.sql
--
-- Lot antifraude 4, dépenses (2026-12-05) — migration 20261205000007, ADR-055.
--   Règle 4 : sous le premier seuil (palier sans étape), seul un SUPER_ADMIN
--     approuve d'office ; un MANAGER reçoit une étape d'approbation.
--   Règle 5 : un palier sans étape ne s'écrit que par un SUPER_ADMIN.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(12);
CREATE TEMP TABLE lot4d_results (name text, passed boolean);

DO $test$
DECLARE
  super_auth uuid := '00000000-0000-0000-0000-000000000001';
  manager_auth uuid := '00000000-0000-0000-0000-000000000004';
  manager_profile uuid; super_profile uuid;
  admin_auth uuid := gen_random_uuid(); admin_profile uuid := gen_random_uuid();
  manager2_auth uuid := gen_random_uuid(); manager2_profile uuid := gen_random_uuid();
  account uuid; category uuid := gen_random_uuid(); term uuid := gen_random_uuid();
  exp_manager uuid := gen_random_uuid(); exp_super uuid := gen_random_uuid();
  envelope jsonb; refused boolean; v_threshold uuid;
BEGIN
  SELECT id INTO manager_profile FROM user_profiles WHERE auth_user_id = manager_auth AND deleted_at IS NULL;
  SELECT id INTO super_profile FROM user_profiles WHERE auth_user_id = super_auth AND deleted_at IS NULL;
  IF manager_profile IS NULL OR super_profile IS NULL THEN RAISE EXCEPTION 'Missing seeded profiles'; END IF;

  INSERT INTO auth.users(id) VALUES (admin_auth), (manager2_auth);
  INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active) VALUES
    (admin_profile, admin_auth, 'ADMIN', 'L4D-A-' || left(admin_profile::text, 6), 'Lot4 admin',
      extensions.crypt('285741', extensions.gen_salt('bf')), true),
    (manager2_profile, manager2_auth, 'MANAGER', 'L4D-M-' || left(manager2_profile::text, 6), 'Lot4 manager 2',
      extensions.crypt('285741', extensions.gen_salt('bf')), true);

  -- Catégorie isolée, palier [0, 1M) sans étape : la règle 4 s'y applique seule.
  SELECT id INTO account FROM accounts WHERE code = '6190' LIMIT 1;
  INSERT INTO expense_categories(id, code, name, account_id)
    VALUES (category, 'L4D-' || left(category::text, 8), 'Lot4 expense fixture', account);
  INSERT INTO expense_terms(id, code, name, category_id)
    VALUES (term, 'L4D-' || left(term::text, 8), 'Lot4 expense fixture', category);
  INSERT INTO expense_approval_thresholds(category_id, amount_min, amount_max, steps)
    VALUES (category, 0, 1000000, '[]');
  INSERT INTO expenses(id, expense_number, category_id, amount, vat_amount, payment_method, description,
                       expense_date, created_by, status, expense_term_id) VALUES
    (exp_manager, 'L4D-' || left(exp_manager::text, 8), category, 50000, 0, 'transfer', 'Lot4 manager',
      CURRENT_DATE, manager_profile, 'draft', term),
    (exp_super, 'L4D-' || left(exp_super::text, 8), category, 50000, 0, 'transfer', 'Lot4 super',
      CURRENT_DATE, super_profile, 'draft', term);

  -- T1-T2 : un MANAGER sous le seuil reçoit une étape ; trace de la politique.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager_auth)::text, true);
  envelope := submit_expense_v4(exp_manager);
  INSERT INTO lot4d_results VALUES ('T1 a manager''s small expense waits for an approver',
    envelope->>'status' = 'submitted' AND NOT (envelope->>'auto_approved')::boolean
    AND (SELECT status = 'submitted' AND jsonb_array_length(required_approval_steps_snapshot) = 1
           FROM expenses WHERE id = exp_manager));
  INSERT INTO lot4d_results VALUES ('T2 the forced approval step is traced',
    EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = exp_manager AND action = 'expense.submitted'
      AND (metadata->>'approver_required_by_policy')::boolean));

  -- T3 : le créateur ne s'approuve pas lui-même.
  UPDATE user_profiles SET pin_hash = extensions.crypt('285741', extensions.gen_salt('bf')) WHERE id = manager_profile;
  refused := false;
  BEGIN
    PERFORM approve_expense_v5(exp_manager, '285741');
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM LIKE '%sod_creator_block%'; END;
  INSERT INTO lot4d_results VALUES ('T3 the creator cannot approve the forced step', refused);

  -- T4 : un autre manager approuve → approved.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', manager2_auth)::text, true);
  PERFORM approve_expense_v5(exp_manager, '285741');
  INSERT INTO lot4d_results VALUES ('T4 a second manager approves the small expense',
    (SELECT status = 'approved' AND NOT auto_approved FROM expenses WHERE id = exp_manager));

  -- T5 : le SUPER_ADMIN garde l'approbation d'office.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', super_auth)::text, true);
  envelope := submit_expense_v4(exp_super);
  INSERT INTO lot4d_results VALUES ('T5 a SUPER_ADMIN small expense is approved at once',
    (envelope->>'auto_approved')::boolean AND (SELECT status = 'approved' FROM expenses WHERE id = exp_super));

  -- T6-T8 : règle 5.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', admin_auth)::text, true);
  refused := false;
  BEGIN
    PERFORM set_expense_threshold_v4(NULL, category, 1000000, 2000000, '[]'::jsonb);
  EXCEPTION WHEN SQLSTATE '42501' THEN refused := SQLERRM LIKE '%threshold_steps_required%'; END;
  INSERT INTO lot4d_results VALUES ('T6 an ADMIN cannot create a bracket without steps', refused);

  SELECT id INTO v_threshold FROM expense_approval_thresholds WHERE category_id = category;
  v_threshold := set_expense_threshold_v4(v_threshold, category, 0, 1000000,
    '[{"label":"Manager approval","role_codes":["MANAGER","ADMIN","SUPER_ADMIN"]}]'::jsonb);
  refused := false;
  BEGIN
    PERFORM set_expense_threshold_v4(v_threshold, category, 0, 1000000, '[]'::jsonb);
  EXCEPTION WHEN SQLSTATE '42501' THEN refused := SQLERRM LIKE '%threshold_steps_required%'; END;
  INSERT INTO lot4d_results VALUES ('T7 an ADMIN cannot remove all steps of a bracket (and can save steps)',
    refused AND (SELECT jsonb_array_length(steps) = 1 FROM expense_approval_thresholds WHERE id = v_threshold));

  PERFORM set_config('request.jwt.claims', json_build_object('sub', super_auth)::text, true);
  PERFORM set_expense_threshold_v4(v_threshold, category, 0, 1000000, '[]'::jsonb);
  INSERT INTO lot4d_results VALUES ('T8 a SUPER_ADMIN can save a bracket without steps',
    (SELECT jsonb_array_length(steps) = 0 FROM expense_approval_thresholds WHERE id = v_threshold));
END
$test$;

SELECT ok(passed, name) FROM lot4d_results ORDER BY name;

SELECT ok(to_regprocedure('public.submit_expense_v3(uuid, uuid)') IS NULL
  AND to_regprocedure('public.set_expense_threshold_v3(uuid, uuid, numeric, numeric, jsonb)') IS NULL,
  'T9 previous versions are dropped');
SELECT ok(NOT has_function_privilege('anon', 'public.submit_expense_v4(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb)', 'EXECUTE'),
  'T10 anon cannot execute the new versions');
SELECT ok(NOT has_function_privilege('public', 'public.submit_expense_v4(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('public', 'public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb)', 'EXECUTE'),
  'T11 PUBLIC cannot execute the new versions');
SELECT ok(has_function_privilege('authenticated', 'public.submit_expense_v4(uuid, uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb)', 'EXECUTE'),
  'T12 authenticated can execute the new versions');

SELECT * FROM finish();
ROLLBACK;
