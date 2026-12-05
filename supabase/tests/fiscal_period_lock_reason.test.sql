-- ADR-052, décision 4 : verrouiller une période exige un motif ; la clôture
-- simple n'en exige pas (famille close_fiscal_period).
-- ADR-055 règle 9 (2026-12-05) : seul le SUPER_ADMIN verrouille ; le profil
-- fixture est donc propriétaire. Le refus du manager vit dans antifraud_lot4_compta_b2b.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(11);

DO $$
DECLARE
  ma uuid := gen_random_uuid(); mp uuid := gen_random_uuid();
  open_id uuid := gen_random_uuid(); closed_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id) VALUES (ma);
  INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
  VALUES (mp,ma,'FLR-M-'||left(mp::text,6),'Lock reason owner fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
  -- Exercice lointain : aucune collision avec les périodes semées.
  INSERT INTO public.fiscal_periods(id,period_start,period_end,status) VALUES
    (open_id,'2092-03-01','2092-03-31','open');
  INSERT INTO public.fiscal_periods(id,period_start,period_end,status,closed_by,closed_at) VALUES
    (closed_id,'2092-04-01','2092-04-30','closed',mp,now());
  PERFORM set_config('flr.manager_auth',ma::text,true);
  PERFORM set_config('flr.manager',mp::text,true);
  PERFORM set_config('flr.open',open_id::text,true);
  PERFORM set_config('flr.closed',closed_id::text,true);
  INSERT INTO public.business_config DEFAULT VALUES ON CONFLICT DO NOTHING;
END $$;

SELECT ok(NOT has_function_privilege('anon','public.close_fiscal_period_v4(uuid,text,boolean,text)','EXECUTE'),
  'anon cannot execute, inherited PUBLIC grant included');
SELECT ok(has_function_privilege('authenticated','public.close_fiscal_period_v4(uuid,text,boolean,text)','EXECUTE'),
  'authenticated keeps execute');
SELECT ok(to_regprocedure('public.close_fiscal_period_v2(uuid,text,boolean)') IS NULL
  AND to_regprocedure('public.reopen_fiscal_period_v1(uuid,text,text)') IS NULL,
  'the superseded period writers are removed');

SELECT pg_temp.authenticate_pin(current_setting('flr.manager_auth')::uuid);
SELECT is(public.close_fiscal_period_v4(current_setting('flr.open')::uuid,'285741',false)->>'new_status',
  'closed','a simple close needs no reason');
SELECT throws_ok($q$ SELECT public.close_fiscal_period_v4(current_setting('flr.closed')::uuid,'285741',true) $q$,
  '22023','reason_required','a lock without a reason is refused');
SELECT throws_ok($q$ SELECT public.close_fiscal_period_v4(current_setting('flr.closed')::uuid,'285741',true,'  ab ') $q$,
  '22023','reason_required','a lock with a reason under three characters is refused');
SELECT is((SELECT failed_login_attempts FROM public.user_profiles WHERE id=current_setting('flr.manager')::uuid),
  0,'a refused reason consumes no PIN attempt');

SELECT is(public.close_fiscal_period_v4(current_setting('flr.closed')::uuid,'285741',true,'  Tax return filed ')->>'new_status',
  'locked','a lock with a reason succeeds');
SELECT ok((SELECT status='locked' AND lock_reason='Tax return filed' AND locked_by=current_setting('flr.manager')::uuid
  AND locked_at IS NOT NULL FROM public.fiscal_periods WHERE id=current_setting('flr.closed')::uuid),
  'the period keeps the trimmed reason and the profile that locked it');
SELECT is((SELECT count(*)::int FROM public.audit_logs
  WHERE action='accounting.period.closed' AND entity_id=current_setting('flr.closed')::uuid
    AND actor_id=current_setting('flr.manager')::uuid AND metadata->>'reason'='Tax return filed'
    AND metadata->>'new_status'='locked'),
  1,'one audit line carries the profile as actor and the reason');

SELECT throws_ok($q$ UPDATE public.fiscal_periods SET lock_reason='x' WHERE id=current_setting('flr.open')::uuid $q$,
  '23514',NULL,'the column refuses a reason under three characters');

SELECT * FROM finish();
ROLLBACK;
