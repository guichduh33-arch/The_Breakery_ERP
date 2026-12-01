-- ADR-052, décisions 1 à 3 : contre-passation d'une écriture manuelle.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(28);

DO $$
DECLARE
  oa uuid := gen_random_uuid(); op uuid := gen_random_uuid();
  ma uuid := gen_random_uuid(); mp uuid := gen_random_uuid();
  aa uuid := gen_random_uuid(); ap uuid := gen_random_uuid();
  a_cash uuid; a_eq uuid;
  m1 uuid := gen_random_uuid(); m3 uuid := gen_random_uuid(); m4 uuid := gen_random_uuid();
  s1 uuid := gen_random_uuid(); d1 uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id) VALUES (oa), (ma), (aa);
  INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
  VALUES (op,oa,'RMJ-O-'||left(op::text,6),'Reversal owner fixture','SUPER_ADMIN',public.hash_pin('285741'),true),
         (mp,ma,'RMJ-M-'||left(mp::text,6),'Reversal manager fixture','MANAGER',public.hash_pin('285741'),true),
         (ap,aa,'RMJ-A-'||left(ap::text,6),'Reversal admin fixture','ADMIN',public.hash_pin('285741'),true);
  SELECT id INTO STRICT a_cash FROM public.accounts WHERE code='1110';
  SELECT id INTO STRICT a_eq   FROM public.accounts WHERE code='3100';
  -- Le jour métier doit être dans une période ouverte pour ces tests.
  UPDATE public.fiscal_periods SET status='open'
   WHERE CURRENT_DATE BETWEEN period_start AND period_end;

  INSERT INTO public.journal_entries(id,entry_number,entry_date,description,reference_type,status,total_debit,total_credit,created_by) VALUES
    (m1,'JE-RMJ-M1',CURRENT_DATE,'Manual fixture','manual','posted',150000,150000,op),
    (m3,'JE-RMJ-M3',CURRENT_DATE,'Manual fixture bank','manual','posted',70000,70000,op),
    (m4,'JE-RMJ-M4',CURRENT_DATE,'Locked manual fixture','manual','locked',20000,20000,op),
    (s1,'JE-RMJ-S1',CURRENT_DATE,'Sale fixture','sale','posted',10000,10000,op),
    (d1,'JE-RMJ-D1',CURRENT_DATE,'Draft fixture','manual','draft',10000,10000,op);
  INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description) VALUES
    (m1,a_cash,150000,0,'Cash in'), (m1,a_eq,0,150000,'Owner equity'),
    (m3,a_cash,70000,0,'Cash in'),  (m3,a_eq,0,70000,'Owner equity'),
    (m4,a_cash,20000,0,NULL),       (m4,a_eq,0,20000,'  '),
    (s1,a_cash,10000,0,NULL),       (s1,a_eq,0,10000,NULL),
    (d1,a_cash,10000,0,NULL),       (d1,a_eq,0,10000,NULL);

  PERFORM set_config('rmj.owner_auth',oa::text,true);
  PERFORM set_config('rmj.owner',op::text,true);
  PERFORM set_config('rmj.manager_auth',ma::text,true);
  PERFORM set_config('rmj.admin_auth',aa::text,true);
  PERFORM set_config('rmj.m4',m4::text,true);
  PERFORM set_config('rmj.cash',a_cash::text,true);
  PERFORM set_config('rmj.m1',m1::text,true);
  PERFORM set_config('rmj.m3',m3::text,true);
  PERFORM set_config('rmj.s1',s1::text,true);
  PERFORM set_config('rmj.d1',d1::text,true);
  PERFORM set_config('rmj.key',gen_random_uuid()::text,true);
  INSERT INTO public.business_config DEFAULT VALUES ON CONFLICT DO NOTHING;
END $$;

SELECT ok(NOT has_function_privilege('anon','public.reverse_manual_je_v1(uuid,text,text,uuid)','EXECUTE'),
  'anon cannot execute, inherited PUBLIC grant included');
SELECT ok(has_function_privilege('authenticated','public.reverse_manual_je_v1(uuid,text,text,uuid)','EXECUTE'),
  'authenticated keeps execute');

-- Sans le droit de création des écritures manuelles : refus.
SELECT pg_temp.authenticate_pin(current_setting('rmj.manager_auth')::uuid);
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0003','forbidden','a profile without the manual entry right is refused');

SELECT pg_temp.authenticate_pin(current_setting('rmj.owner_auth')::uuid);
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','285741',NULL) $q$,
  '22023','invalid_request','a missing idempotency key is refused');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount',NULL,gen_random_uuid()) $q$,
  'P0001','pin_required','a missing PIN is refused');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'  ','285741',gen_random_uuid()) $q$,
  '22023','reason_required','a blank reason is refused');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'ab','285741',gen_random_uuid()) $q$,
  '22023','reason_required','a reason under three characters is refused');
SELECT is(public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','999999',gen_random_uuid())->>'error',
  'invalid_pin','a wrong PIN returns a refusal');
SELECT is((SELECT failed_login_attempts FROM public.user_profiles WHERE id=current_setting('rmj.owner')::uuid),
  1,'the wrong PIN is counted');
UPDATE public.user_profiles SET failed_login_attempts=0 WHERE id=current_setting('rmj.owner')::uuid;

SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(gen_random_uuid(),'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0002','journal_entry_not_found','an unknown entry is refused');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.s1')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0001','not_manual_entry','an entry of a business flow is refused');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.d1')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0001','journal_entry_not_posted','a draft entry is refused');

-- Contre-passation réussie.
SELECT is(public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'  Wrong amount ','285741',
  current_setting('rmj.key')::uuid)->>'replayed','false','the owner reverses a manual entry');
SELECT ok((SELECT entry_date=CURRENT_DATE AND reference_type='manual' AND status='posted'
  AND total_debit=150000 AND total_credit=150000 AND created_by=current_setting('rmj.owner')::uuid
  AND description='Reversal of JE-RMJ-M1: Wrong amount' AND metadata->>'reason'='Wrong amount'
  FROM public.journal_entries WHERE metadata->>'reverses'=current_setting('rmj.m1')),
  'the reversal is dated today, manual, posted, by the profile, with the trimmed reason');
SELECT is((SELECT count(*)::int FROM public.journal_entry_lines l
  JOIN public.journal_entries je ON je.id=l.journal_entry_id
  WHERE je.metadata->>'reverses'=current_setting('rmj.m1')
    AND ((l.account_id=current_setting('rmj.cash')::uuid AND l.debit=0 AND l.credit=150000)
      OR (l.account_id<>current_setting('rmj.cash')::uuid AND l.debit=150000 AND l.credit=0))),
  2,'each line is mirrored on the same account');
SELECT ok((SELECT metadata->>'reversed_by' = (SELECT id::text FROM public.journal_entries
  WHERE metadata->>'reverses'=current_setting('rmj.m1'))
  FROM public.journal_entries WHERE id=current_setting('rmj.m1')::uuid),
  'the original points to its reversal');
SELECT is((SELECT sum(l.debit-l.credit) FROM public.journal_entry_lines l
  JOIN public.journal_entries je ON je.id=l.journal_entry_id
  WHERE l.account_id=current_setting('rmj.cash')::uuid
    AND (je.id=current_setting('rmj.m1')::uuid OR je.metadata->>'reverses'=current_setting('rmj.m1'))),
  0::numeric,'the original and its reversal net to zero');
SELECT is((SELECT count(*)::int FROM public.audit_logs
  WHERE action='accounting.je.manual_reversed' AND entity_id=current_setting('rmj.m1')::uuid
    AND actor_id=current_setting('rmj.owner')::uuid AND metadata->>'reason'='Wrong amount'
    AND metadata->>'original_entry_number'='JE-RMJ-M1'),
  1,'one audit line carries the profile as actor and the reason');

-- Rejeu et doubles.
SELECT is(public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','285741',
  current_setting('rmj.key')::uuid)->>'replayed','true','a replay with the same key returns the first result');
SELECT is((SELECT count(*)::int FROM public.journal_entries WHERE metadata->>'reverses'=current_setting('rmj.m1')),
  1,'the replay posts nothing more');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0001','journal_entry_already_reversed','an entry is reversed only once');
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(
    (SELECT id FROM public.journal_entries WHERE metadata->>'reverses'=current_setting('rmj.m1')),
    'Undo the undo','285741',gen_random_uuid()) $q$,
  'P0001','reversal_not_reversible','a reversal cannot be reversed');

-- Une écriture verrouillée se contre-passe ; une ligne sans libellé reprend le numéro.
SELECT is(public.reverse_manual_je_v1(current_setting('rmj.m4')::uuid,'Wrong account','285741',gen_random_uuid())->>'replayed',
  'false','a locked manual entry is reversed');
SELECT is((SELECT count(*)::int FROM public.journal_entry_lines l
  JOIN public.journal_entries je ON je.id=l.journal_entry_id
  WHERE je.metadata->>'reverses'=current_setting('rmj.m4') AND l.description='Reversal: JE-RMJ-M4'),
  2,'a line without a label is described by the original entry number');

-- La clé d'un autre profil ne sert pas de rejeu.
SELECT pg_temp.authenticate_pin(current_setting('rmj.admin_auth')::uuid);
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m1')::uuid,'Wrong amount','285741',
    current_setting('rmj.key')::uuid) $q$,
  'P0001','journal_entry_already_reversed','another profile reusing the key gets a refusal, not a replay');
SELECT pg_temp.authenticate_pin(current_setting('rmj.owner_auth')::uuid);

-- Réserve de l'ADR-048 : rapprochement bancaire finalisé sur le jour.
INSERT INTO public.bank_reconciliations(account_id,period_start,period_end,currency,status,created_by,finalized_by,finalized_at,snapshot)
VALUES (current_setting('rmj.cash')::uuid,CURRENT_DATE,CURRENT_DATE,'IDR','finalized',
  current_setting('rmj.owner')::uuid,current_setting('rmj.owner')::uuid,now(),'{}'::jsonb);
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m3')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0001','bank_period_finalized','a reversal into a finalized bank reconciliation is refused');

-- Période close sur le jour : refus (contrôlé avant le rapprochement).
UPDATE public.fiscal_periods SET status='closed' WHERE CURRENT_DATE BETWEEN period_start AND period_end;
SELECT throws_ok($q$ SELECT public.reverse_manual_je_v1(current_setting('rmj.m3')::uuid,'Wrong amount','285741',gen_random_uuid()) $q$,
  'P0004',NULL,'a reversal into a closed period is refused');
SELECT is((SELECT count(*)::int FROM public.journal_entries WHERE metadata->>'reverses'=current_setting('rmj.m3')),
  0,'refused reversals post nothing');

SELECT * FROM finish();
ROLLBACK;
