-- ADR-060 — page Contrôles du propriétaire : fonctions de contrôle en lecture seule, réservées au
-- SUPER_ADMIN, et notes « déjà expliqué » rattachées à la clé d'une alerte.
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001). Refus testé avec un compte actif non SUPER_ADMIN
-- et sans authentification. Transaction annulée.
BEGIN;
SELECT plan(16);

CREATE TEMP TABLE _c AS
SELECT (SELECT id FROM user_profiles WHERE auth_user_id = '00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       (SELECT auth_user_id FROM user_profiles WHERE role_code <> 'SUPER_ADMIN' AND deleted_at IS NULL
         AND auth_user_id IS NOT NULL LIMIT 1) AS other_uid,
       NULL::uuid AS e_day, NULL::uuid AS e_perm;

-- 1-4 : droits
SELECT ok(NOT has_function_privilege('anon', 'public.controls_daily_v2(date)', 'EXECUTE'), 'anon cannot run the daily controls');
SELECT ok(NOT has_function_privilege('anon', 'public.controls_weekly_v1(date)', 'EXECUTE'), 'anon cannot run the weekly controls');
SELECT ok(NOT has_function_privilege('authenticated', 'public._controls_attach_explanations_v1(jsonb, date)', 'EXECUTE'),
          'internal helper is not callable by clients');
SELECT ok(NOT has_table_privilege('authenticated', 'public.control_explanations', 'SELECT'),
          'explanations table is not readable directly');

-- 5 : sans authentification
SELECT set_config('request.jwt.claims', '', true);
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT throws_ok($$ SELECT public.controls_daily_v2(NULL) $$, 'P0003', 'unauthenticated', 'no session is refused');

-- 6-7 : compte non SUPER_ADMIN
SELECT set_config('request.jwt.claims', json_build_object('sub', (SELECT other_uid FROM _c), 'role', 'authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub', (SELECT other_uid FROM _c)::text, true);
SELECT throws_ok($$ SELECT public.controls_daily_v2(NULL) $$, 'P0003', 'super_admin_only', 'a non-owner cannot run the daily controls');
SELECT throws_ok($$ SELECT public.control_explanation_set_v1('Q3:void:x', 'note', NULL) $$, 'P0003', 'super_admin_only',
                 'a non-owner cannot write an explanation');

-- 8-9 : propriétaire, forme des réponses
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);
SELECT ok(jsonb_typeof(public.controls_daily_v2(current_date - 1)->'findings') = 'array'
          AND (public.controls_daily_v2(current_date - 1)->>'day')::date = current_date - 1,
          'owner gets the daily findings for the requested day');
SELECT ok(jsonb_typeof(public.controls_weekly_v1(current_date)->'findings') = 'array'
          AND (public.controls_weekly_v1(current_date)->>'period_end')::date = current_date - 1,
          'owner gets the weekly findings for the 7 days before the end date');

-- 10 : note vide refusée
SELECT throws_ok($$ SELECT public.control_explanation_set_v1('Q3:void:x', '   ', NULL) $$, 'P0001', 'note_required', 'empty note is refused');

-- 11-13 : rattachement — la note du jour prime sur la permanente ; un autre jour garde la permanente
UPDATE _c SET e_perm = public.control_explanation_set_v1('TEST:adr060:a', 'permanent note', NULL);
UPDATE _c SET e_day  = public.control_explanation_set_v1('TEST:adr060:a', 'note for the day', date '2026-12-01');
SELECT is(public._controls_attach_explanations_v1('[{"ctl":"Q3","sev":"red","key":"TEST:adr060:a"}]', date '2026-12-01')->0->'explanation'->>'note',
          'note for the day', 'the day note wins over the permanent note');
SELECT is(public._controls_attach_explanations_v1('[{"ctl":"Q3","sev":"red","key":"TEST:adr060:a"}]', date '2026-12-02')->0->'explanation'->>'note',
          'permanent note', 'another day falls back to the permanent note');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action = 'control.explanation_set' AND actor_id = (SELECT prof FROM _c)
             AND entity_id IN ((SELECT e_day FROM _c), (SELECT e_perm FROM _c))),
          2, 'each explanation is audited with the owner profile id');

-- 14 : poser à nouveau remplace la note active (une seule active par clé et par jour)
SELECT public.control_explanation_set_v1('TEST:adr060:a', 'second permanent note', NULL);
SELECT is((SELECT count(*)::int FROM control_explanations WHERE control_key = 'TEST:adr060:a' AND business_day IS NULL AND removed_at IS NULL),
          1, 'setting again replaces the active permanent note');

-- 15-16 : retrait
SELECT ok(public.control_explanation_remove_v1((SELECT e_day FROM _c)), 'owner can remove an explanation');
SELECT throws_ok(format('SELECT public.control_explanation_remove_v1(%L)', (SELECT e_day FROM _c)), 'P0002', 'explanation_not_found',
                 'removing twice is refused');

SELECT * FROM finish();
ROLLBACK;
