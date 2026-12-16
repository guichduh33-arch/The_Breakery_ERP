-- ADR-053 : relier une ligne bancaire à une écriture datée hors de la période
-- du relevé, et finaliser avec des soldes justes des deux côtés.
-- ADR-054 : écart d'arrondi accepté jusqu'à 2 000 IDR inclus.
-- Fixtures jetables en 2091 ; aucune donnée réelle, aucune transaction persistée.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(26);
CREATE TEMP TABLE op_fixture(auth_id uuid,actor uuid,bank uuid,income uuid,opening numeric,
 jan uuid,feb uuid,mar uuid,jan_bank uuid,feb_bank uuid,mar_bank uuid[],jan_final jsonb,feb_final jsonb);
CREATE TEMP TABLE op_gl(label text PRIMARY KEY,id uuid,je_id uuid);
DO $$ DECLARE a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();BEGIN
 INSERT INTO auth.users(id) VALUES(a);
 INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
 VALUES(p,a,'BOP-'||left(p::text,8),'Bank outside period fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
 PERFORM pg_temp.authenticate_pin(a);
 INSERT INTO op_fixture(auth_id,actor,bank,income,opening)
 SELECT a,p,(SELECT id FROM public.accounts WHERE code='1113'),
  (SELECT id FROM public.accounts WHERE account_class=4 AND is_active AND is_postable AND deleted_at IS NULL AND code<>'4960' ORDER BY code LIMIT 1),
  (SELECT coalesce(sum(l.debit-l.credit),0) FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
   JOIN public.accounts ac ON ac.id=l.account_id WHERE ac.code='1113' AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<'2091-01-01');
END $$;
INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES
 ('2091-01-01','2091-01-31','open','Bank outside period pgTAP'),('2091-02-01','2091-02-28','open','Bank outside period pgTAP'),
 ('2091-03-01','2091-03-31','open','Bank outside period pgTAP'),('2091-04-01','2091-04-30','open','Bank outside period pgTAP');
-- late50 : reçu en banque le 7 janvier, passé au livre le 3 février.
-- early30 : passé au livre le 10 janvier, reçu en banque le 5 février.
-- far11 : daté du 20 mars, hors de toute fenêtre de janvier.
DO $$ DECLARE f record;v jsonb;spec record;BEGIN
 SELECT * INTO f FROM op_fixture;
 FOR spec IN SELECT * FROM (VALUES('late50',50::numeric,'2091-02-03'::date),('early30',30,'2091-01-10'),('far11',11,'2091-03-20')) s(label,amount,d) LOOP
  v:=public.create_manual_je_v2('Outside period fixture '||spec.label,spec.d,jsonb_build_array(
   jsonb_build_object('account_id',f.bank,'debit',spec.amount,'credit',0),
   jsonb_build_object('account_id',f.income,'debit',0,'credit',spec.amount)),'285741');
  INSERT INTO op_gl SELECT spec.label,l.id,l.journal_entry_id FROM public.journal_entry_lines l
   WHERE l.journal_entry_id=(v->>'je_id')::uuid AND l.account_id=f.bank;
 END LOOP;
END $$;
UPDATE op_fixture SET jan=(public.bank_reconciliation_import_v2(jsonb_build_object('account_id',bank,'period_start','2091-01-01',
 'period_end','2091-01-31','currency','IDR','opening_balance',opening,'closing_balance',opening+50,'source_sha256',repeat('d',64),
 'sheet_name','Sheet1','file_name','jan.csv','rows',jsonb_build_array(jsonb_build_object('source_row',2,'date','2091-01-07',
 'amount',50,'description','Customer transfer booked late'))),gen_random_uuid(),true)->>'reconciliation_id')::uuid;
UPDATE op_fixture SET feb=(public.bank_reconciliation_import_v2(jsonb_build_object('account_id',bank,'period_start','2091-02-01',
 'period_end','2091-02-28','currency','IDR','opening_balance',opening+50,'closing_balance',opening+80,'source_sha256',repeat('f',64),
 'sheet_name','Sheet1','file_name','feb.csv','rows',jsonb_build_array(jsonb_build_object('source_row',2,'date','2091-02-05',
 'amount',30,'description','Customer transfer booked early'))),gen_random_uuid(),true)->>'reconciliation_id')::uuid;
UPDATE op_fixture f SET jan_bank=(SELECT id FROM public.bank_statement_lines WHERE reconciliation_id=f.jan),
 feb_bank=(SELECT id FROM public.bank_statement_lines WHERE reconciliation_id=f.feb);
CREATE FUNCTION pg_temp.lists(p_rec uuid,p_days integer,p_label text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT x FROM jsonb_array_elements(public.bank_reconciliation_detail_v4(p_rec,0,NULL,100,p_days)->'gl_lines') x
 WHERE x->>'id'=(SELECT id::text FROM op_gl WHERE label=p_label);
$$;

-- Versions et droits.
SELECT ok(to_regprocedure('public.bank_reconciliation_detail_v2(uuid,bigint,uuid,integer)') IS NULL
 AND to_regprocedure('public.bank_reconciliation_match_v2(uuid,uuid[],uuid[],uuid)') IS NULL
 AND to_regprocedure('public.bank_reconciliation_finalize_v3(uuid,jsonb,uuid)') IS NULL
 AND to_regprocedure('public.bank_reconciliation_post_v7(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[])') IS NULL,
 'previous detail, match, finalize and post versions are dropped');
SELECT ok(NOT has_function_privilege('anon','public.bank_reconciliation_detail_v4(uuid,bigint,uuid,integer,integer)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_match_v3(uuid,uuid[],uuid[],uuid)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_finalize_v5(uuid,jsonb,uuid)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE'),
 'anon cannot execute the new versions, including through PUBLIC');

-- Fenêtre d'affichage.
SELECT ok((SELECT pg_temp.lists(jan,0,'late50') IS NULL FROM op_fixture),'without a window, a free line dated after the period is not listed');
SELECT is((SELECT pg_temp.lists(jan,31,'late50')->>'outside_period' FROM op_fixture),'true','a 31-day window lists it, flagged outside the period');
SELECT ok((SELECT pg_temp.lists(jan,31,'far11') IS NULL FROM op_fixture),'a line beyond the window stays hidden');
SELECT is((SELECT pg_temp.lists(jan,0,'early30')->>'outside_period' FROM op_fixture),'false','an in-period line is not flagged');
SELECT throws_ok($q$SELECT public.bank_reconciliation_detail_v4(jan,0,NULL,100,367) FROM op_fixture$q$,'22023','invalid_outside_window',
 'the window is bounded to one year');

-- Liens hors période.
SELECT ok((SELECT (public.bank_reconciliation_match_v3(jan,ARRAY[jan_bank],ARRAY[(SELECT id FROM op_gl WHERE label='late50')],gen_random_uuid())->>'ok')::boolean
 FROM op_fixture),'a January bank line matches a ledger line dated in February');
SELECT is((SELECT pg_temp.lists(jan,0,'late50')->>'outside_period' FROM op_fixture),'true','a line matched here stays listed without a window');
SELECT ok((SELECT (public.bank_reconciliation_match_v3(feb,ARRAY[feb_bank],ARRAY[(SELECT id FROM op_gl WHERE label='early30')],gen_random_uuid())->>'ok')::boolean
 FROM op_fixture),'a February bank line matches a ledger line dated in January while January is a draft');
SELECT ok((SELECT pg_temp.lists(jan,0,'early30') IS NULL FROM op_fixture),'January no longer lists a line matched by February');
SELECT throws_ok($q$SELECT public.bank_reconciliation_match_v3(jan,ARRAY[jan_bank],ARRAY[(SELECT id FROM op_gl WHERE label='early30')],gen_random_uuid()) FROM op_fixture$q$,
 '22023','bank_line_unavailable','a matched line is never claimed twice');

-- Finalisation dans l'ordre, soldes justes.
SELECT throws_ok($q$SELECT public.bank_reconciliation_finalize_v5(feb,'[]',gen_random_uuid()) FROM op_fixture$q$,'22023',
 'reconciliations_must_finalize_in_order','February cannot finalize before January');
SELECT throws_ok($q$SELECT public.bank_reconciliation_finalize_v5(jan,jsonb_build_array(jsonb_build_object('gl_line_id',
 (SELECT id FROM op_gl WHERE label='early30'),'reason','Manual reason')),gen_random_uuid()) FROM op_fixture$q$,'22023',
 'every_unmatched_gl_requires_transit_reason','a line matched later is carried automatically, not by hand');
UPDATE op_fixture SET jan_final=public.bank_reconciliation_finalize_v5(jan,'[]',gen_random_uuid());
SELECT is((SELECT jan_final->>'status' FROM op_fixture),'finalized','January finalizes with a late and an early booking');
SELECT is((SELECT (jan_final->>'late_total')::numeric FROM op_fixture),50::numeric,'the late booking is counted at closing');
SELECT is((SELECT (jan_final->>'auto_transit_count')::int FROM op_fixture),1,'the early booking is carried automatically');
SELECT is((SELECT reason FROM public.bank_reconciliation_transit t,op_fixture f WHERE t.reconciliation_id=f.jan
 AND t.gl_line_id=(SELECT id FROM op_gl WHERE label='early30')),'Matched in the 2091-02-01 to 2091-02-28 reconciliation',
 'the automatic carry has a written reason');
SELECT is((SELECT public._bank_source_integrity(jan)->>'state' FROM op_fixture),'consistent','January source is consistent after finalization');
UPDATE public.journal_entry_lines SET debit=51 WHERE id=(SELECT id FROM op_gl WHERE label='late50');
SELECT is((SELECT public._bank_source_integrity(jan)->>'state' FROM op_fixture),'changed',
 'the frozen fingerprint covers a matched line dated after the period');
UPDATE public.journal_entry_lines SET debit=50 WHERE id=(SELECT id FROM op_gl WHERE label='late50');
UPDATE op_fixture SET feb_final=public.bank_reconciliation_finalize_v5(feb,'[]',gen_random_uuid());
SELECT is((SELECT feb_final->>'status' FROM op_fixture),'finalized','February opening counts the line already banked in January');
SELECT is((SELECT (feb_final->>'early_total')::numeric FROM op_fixture),50::numeric,'early total equals the January late booking');

-- ADR-054 : arrondi jusqu'à 2 000 IDR inclus, avec une source datée hors période.
DO $$ DECLARE f record;v jsonb;spec record;BEGIN
 SELECT * INTO f FROM op_fixture;
 FOR spec IN SELECT * FROM (VALUES('pay2000',102000::numeric,'2091-04-02'::date),('pay2000c',52000.01,'2091-03-12')) s(label,amount,d) LOOP
  v:=public.create_manual_je_v2('Rounding fixture '||spec.label,spec.d,jsonb_build_array(
   jsonb_build_object('account_id',f.income,'debit',spec.amount,'credit',0),
   jsonb_build_object('account_id',f.bank,'debit',0,'credit',spec.amount)),'285741');
  UPDATE public.journal_entries SET reference_type='purchase_payment',reference_id=gen_random_uuid() WHERE id=(v->>'je_id')::uuid;
  INSERT INTO op_gl SELECT spec.label,l.id,l.journal_entry_id FROM public.journal_entry_lines l
   WHERE l.journal_entry_id=(v->>'je_id')::uuid AND l.account_id=f.bank;
 END LOOP;
END $$;
UPDATE op_fixture SET mar=(public.bank_reconciliation_import_v2(jsonb_build_object('account_id',bank,'period_start','2091-03-01',
 'period_end','2091-03-31','currency','IDR','source_sha256',repeat('9',64),'sheet_name','Sheet1','file_name','mar.csv','rows',jsonb_build_array(
  jsonb_build_object('source_row',2,'date','2091-03-20','amount',-100000,'description','Supplier transfer'),
  jsonb_build_object('source_row',3,'date','2091-03-21','amount',-50000,'description','Supplier transfer'))),gen_random_uuid(),true)->>'reconciliation_id')::uuid;
UPDATE op_fixture f SET mar_bank=(SELECT array_agg(id ORDER BY ordinal) FROM public.bank_statement_lines WHERE reconciliation_id=f.mar);
CREATE FUNCTION pg_temp.rnd(p_index integer,p_label text,p_fee numeric) RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.bank_reconciliation_post_v9(mar,ARRAY[mar_bank[p_index]],'{}',NULL,p_fee,'2091-03-21','Rounding difference',
  '285741',gen_random_uuid(),'rounding',ARRAY[(SELECT id FROM op_gl WHERE label=p_label)]) FROM op_fixture;
$$;
SELECT throws_ok($q$SELECT pg_temp.rnd(2,'pay2000c',2000.01)$q$,'22023','rounding_amount_mismatch','a gap above 2 000 IDR is refused');
SELECT ok((pg_temp.rnd(1,'pay2000',2000)->>'ok')::boolean,'a gap of exactly 2 000 IDR posts as rounding, source dated after the period');
SELECT is((SELECT kind||':'||fee_amount FROM public.bank_reconciliation_entries e,op_fixture f WHERE e.reconciliation_id=f.mar),
 'rounding:2000','entry recorded as a 2 000 IDR rounding');
SELECT is((SELECT sum(l.credit-l.debit) FROM public.journal_entry_lines l JOIN public.bank_reconciliation_entries e ON e.journal_entry_id=l.journal_entry_id
 JOIN public.accounts a ON a.id=l.account_id,op_fixture f WHERE e.reconciliation_id=f.mar AND a.code='4960'),2000::numeric,
 'the bank paid 2 000 less: a rounding gain on 4960');
SELECT * FROM finish();
ROLLBACK;
