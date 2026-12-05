-- supabase/tests/pin_lockout.test.sql
-- S38 Wave A Task A3 (SEC-06) — _verify_pin_with_lockout + record_pin_failure (v2, politique configurable) + gate P0004.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
--
-- Les refus métier JSON conservent désormais les compteurs. Ce fichier garde
-- les preuves du helper, du verrou actif, des audits et du retour au succès.
BEGIN;
SELECT plan(12);

DO $$
DECLARE
  v_auth UUID; v_prof UUID; v_sess UUID; v_zr UUID;
  v_failed_base INT; v_locked_base INT;
BEGIN
  -- Caller : un user avec zreports.sign, PIN connu (tx-local, rollback).
  SELECT up.auth_user_id, up.id INTO v_auth, v_prof
    FROM user_profiles up
   WHERE up.deleted_at IS NULL AND up.auth_user_id IS NOT NULL
     AND has_permission(up.auth_user_id, 'zreports.sign')
   LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);
  UPDATE user_profiles
     SET pin_hash = extensions.crypt('424242', extensions.gen_salt('bf')),
         failed_login_attempts = 0, locked_until = NULL
   WHERE id = v_prof;
  -- T1 à T6 supposent la politique par défaut (5 échecs, 15 minutes).
  UPDATE business_config SET pin_max_failed = 5, pin_lockout_minutes = 15 WHERE id = 1;

  -- S77 (D-7) : clôture transactionnelle d'une éventuelle session ouverte
  -- fuitée pour ce profil (annulée par le ROLLBACK final).
  UPDATE pos_sessions SET status='closed', closed_at=now(), closed_by=v_prof, closing_cash=0
   WHERE opened_by = v_prof AND status='open';

  INSERT INTO pos_sessions (opened_by, opening_cash, status)
    VALUES (v_prof, 0, 'open') RETURNING id INTO v_sess;
  INSERT INTO z_reports (shift_id, snapshot) VALUES (v_sess, '{}'::jsonb) RETURNING id INTO v_zr;

  SELECT count(*) INTO v_failed_base FROM audit_logs WHERE action = 'pin.failed' AND entity_id = v_prof;
  SELECT count(*) INTO v_locked_base FROM audit_logs WHERE action = 'pin.locked' AND entity_id = v_prof;

  PERFORM set_config('breakery.v_prof', v_prof::text, true);
  PERFORM set_config('breakery.v_zr', v_zr::text, true);
  PERFORM set_config('breakery.failed_base', v_failed_base::text, true);
  PERFORM set_config('breakery.locked_base', v_locked_base::text, true);
END $$;

-- T1 : helper happy path
SELECT is(
  _verify_pin_with_lockout(current_setting('breakery.v_prof')::uuid, '424242'),
  true, 'T1 helper returns true on correct PIN');

-- T2 : 5 échecs standalone → compteur + lock posés (le helper retourne false sans raise,
-- donc ses écritures persistent dans NOTRE transaction)
DO $$
DECLARE i INT; v_r BOOLEAN;
BEGIN
  FOR i IN 1..5 LOOP
    v_r := _verify_pin_with_lockout(current_setting('breakery.v_prof')::uuid, '000000');
    IF v_r THEN RAISE EXCEPTION 'helper returned true on wrong PIN'; END IF;
  END LOOP;
END $$;
SELECT isnt(
  (SELECT locked_until FROM user_profiles WHERE id = current_setting('breakery.v_prof')::uuid),
  NULL, 'T2a locked_until set after 5 failures');
SELECT is(
  (SELECT failed_login_attempts FROM user_profiles WHERE id = current_setting('breakery.v_prof')::uuid),
  5, 'T2b failed_login_attempts = 5');

-- T3 : 6e tentative → P0004 account_locked
SELECT throws_ok(
  $$ SELECT _verify_pin_with_lockout(current_setting('breakery.v_prof')::uuid, '000000') $$,
  'P0004', NULL, 'T3 6th attempt raises P0004 account_locked');

-- T4 : audit trail — 4 pin.failed + 1 pin.locked (deltas vs baseline)
SELECT is(
  (SELECT count(*)::int - current_setting('breakery.failed_base')::int
     FROM audit_logs WHERE action = 'pin.failed' AND entity_id = current_setting('breakery.v_prof')::uuid),
  4, 'T4a 4 pin.failed audit rows');
SELECT is(
  (SELECT count(*)::int - current_setting('breakery.locked_base')::int
     FROM audit_logs WHERE action = 'pin.locked' AND entity_id = current_setting('breakery.v_prof')::uuid),
  1, 'T4b 1 pin.locked audit row');

-- T5 : reset admin, 1 échec puis 1 succès → compteur retombe à 0
DO $$
DECLARE v_r BOOLEAN;
BEGIN
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL
   WHERE id = current_setting('breakery.v_prof')::uuid;
  v_r := _verify_pin_with_lockout(current_setting('breakery.v_prof')::uuid, '111111'); -- échec → 1
  v_r := _verify_pin_with_lockout(current_setting('breakery.v_prof')::uuid, '424242'); -- succès → reset
END $$;
SELECT is(
  (SELECT failed_login_attempts FROM user_profiles WHERE id = current_setting('breakery.v_prof')::uuid),
  0, 'T5 success resets failed_login_attempts to 0');

-- T6 : gate effectif DANS la RPC — caller locké → sign_zreport_v3 raise P0004 (même avec bon PIN)
DO $$ BEGIN
  UPDATE user_profiles SET locked_until = now() + interval '10 minutes'
   WHERE id = current_setting('breakery.v_prof')::uuid;
END $$;
SELECT throws_ok(
  $$ SELECT sign_zreport_v3(current_setting('breakery.v_zr')::uuid, '424242') $$,
  'P0004', NULL, 'T6 locked caller cannot sign zreport even with correct PIN');

-- T7 : REVOKEs — helper + record_pin_failure_v1 inaccessibles aux rôles applicatifs
SELECT is(
  (SELECT has_function_privilege('authenticated', 'public._verify_pin_with_lockout(uuid, text)', 'EXECUTE')
       OR has_function_privilege('anon', 'public._verify_pin_with_lockout(uuid, text)', 'EXECUTE')
       OR has_function_privilege('authenticated', 'public.record_pin_failure_v2(uuid, text)', 'EXECUTE')
       OR has_function_privilege('anon', 'public.record_pin_failure_v2(uuid, text)', 'EXECUTE')),
  false, 'T7 helper + record_pin_failure_v2 revoked from authenticated and anon');

-- T8 : record_pin_failure_v2 suit la politique du propriétaire (lot antifraude 2) :
-- avec pin_max_failed = 3, le 2e échec ne verrouille pas, le 3e verrouille.
DO $$
DECLARE i INT; v_r JSONB; v_second JSONB;
BEGIN
  UPDATE business_config SET pin_max_failed = 3, pin_lockout_minutes = 20 WHERE id = 1;
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL
   WHERE id = current_setting('breakery.v_prof')::uuid;
  FOR i IN 1..3 LOOP
    v_r := record_pin_failure_v2(current_setting('breakery.v_prof')::uuid, 'process-payment');
    IF i = 2 THEN v_second := v_r; END IF;
  END LOOP;
  PERFORM set_config('breakery.t8_ok',
    ((v_second->>'locked')::boolean = false
     AND (v_r->>'locked')::boolean = true AND (v_r->>'attempts')::int = 3
     AND (SELECT locked_until > now() + interval '19 minutes' FROM user_profiles
           WHERE id = current_setting('breakery.v_prof')::uuid))::text, true);
END $$;
SELECT is(current_setting('breakery.t8_ok'), 'true', 'T8 record_pin_failure_v2 locks at the configured failure count and duration');

-- T9/T10 : non-régression happy path — caller débloqué, bon PIN → zreport signé
DO $$ DECLARE v_res JSONB;
BEGIN
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL
   WHERE id = current_setting('breakery.v_prof')::uuid;
  v_res := sign_zreport_v3(current_setting('breakery.v_zr')::uuid, '424242');
  PERFORM set_config('breakery.t9_ok', ((v_res->>'status') = 'signed')::text, true);
END $$;
SELECT is(current_setting('breakery.t9_ok'), 'true', 'T9 correct PIN signs zreport after unlock');
SELECT is(
  (SELECT failed_login_attempts FROM user_profiles WHERE id = current_setting('breakery.v_prof')::uuid),
  0, 'T10 happy path leaves counter at 0');

SELECT * FROM finish();
ROLLBACK;
