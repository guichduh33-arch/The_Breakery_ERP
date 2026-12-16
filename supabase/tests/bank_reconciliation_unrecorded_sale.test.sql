-- ADR-075 : un versement supérieur aux ventes enregistrées se rapproche en
-- déclarant la vente non saisie en caisse. Cas réel du 2026-12-13 : versement
-- QRIS de 2 965 368 pour 2 952 000 de ventes, une vente de 30 000 non saisie.
-- Fixtures jetables : aucune donnée bancaire réelle, aucune transaction persistée.
BEGIN;
\ir helpers/pin_session.sql
SELECT no_plan();
CREATE TEMP TABLE uns_fixture(actor uuid,bank uuid,qris uuid,expense uuid,revenue uuid,pb1 uuid,rec uuid,
 bank_ids uuid[],clearing_ids uuid[],posted jsonb,reversed jsonb);
DO $$ DECLARE a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();b uuid;q uuid;inc uuid;r jsonb;v jsonb;BEGIN
 INSERT INTO auth.users(id) VALUES(a);
 INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
 VALUES(p,a,'UNS-'||left(p::text,8),'Unrecorded sale fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
 PERFORM pg_temp.authenticate_pin(a);
 SELECT id INTO b FROM public.accounts WHERE code='1113';
 SELECT id INTO q FROM public.accounts WHERE code='1115';
 SELECT id INTO inc FROM public.accounts WHERE code='4100';
 INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES('2088-05-01','2088-05-31','open','Unrecorded sale pgTAP');
 IF NOT EXISTS(SELECT 1 FROM public.fiscal_periods WHERE CURRENT_DATE BETWEEN period_start AND period_end) THEN
  INSERT INTO public.fiscal_periods(period_start,period_end,status,notes)
  VALUES(date_trunc('month',CURRENT_DATE)::date,(date_trunc('month',CURRENT_DATE)+interval '1 month -1 day')::date,'open','Unrecorded sale pgTAP today');
 END IF;
 r:=public.bank_reconciliation_import_v2(jsonb_build_object('account_id',b,'period_start','2088-05-01','period_end','2088-05-31',
  'currency','IDR','source_sha256',repeat('d',64),'sheet_name','Sheet1','file_name','unrecorded.csv','rows',jsonb_build_array(
   jsonb_build_object('source_row',2,'date','2088-05-03','amount',2965368,'description','QRIS payout above recorded sales','reference','UNS-A'),
   jsonb_build_object('source_row',3,'date','2088-05-04','amount',-6500,'description','Bank fee','reference','UNS-B'))),
  gen_random_uuid(),true);
 -- Ventes QRIS enregistrées de la veille, débit 1115 comme une vente de caisse.
 v:=public.create_manual_je_v2('QRIS sales fixture','2088-05-02',jsonb_build_array(
  jsonb_build_object('account_id',q,'debit',2952000,'credit',0),jsonb_build_object('account_id',inc,'debit',0,'credit',2952000)),'285741');
 UPDATE public.journal_entries SET reference_type='sale',reference_id=gen_random_uuid() WHERE id=(v->>'je_id')::uuid;
 INSERT INTO uns_fixture SELECT p,b,q,
  (SELECT id FROM public.accounts WHERE account_class=6 AND is_active AND is_postable AND deleted_at IS NULL ORDER BY code LIMIT 1),
  inc,(SELECT id FROM public.accounts WHERE code='2110'),(r->>'reconciliation_id')::uuid,
  (SELECT array_agg(id ORDER BY ordinal) FROM public.bank_statement_lines WHERE reconciliation_id=(r->>'reconciliation_id')::uuid),
  (SELECT array_agg(id) FROM public.journal_entry_lines WHERE journal_entry_id=(v->>'je_id')::uuid AND account_id=q),NULL,NULL;
END $$;
CREATE FUNCTION pg_temp.settle(p_fee numeric,p_unrecorded numeric,p_kind text DEFAULT 'settlement',p_bank_index int DEFAULT 1)
RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.bank_reconciliation_post_v9(rec,ARRAY[bank_ids[p_bank_index]],
  CASE WHEN p_kind='settlement' THEN clearing_ids ELSE '{}'::uuid[] END,expense,p_fee,'2088-05-03',
  'QRIS payout with a sale not recorded at the till','285741',gen_random_uuid(),p_kind,'{}',p_unrecorded) FROM uns_fixture;
$$;

-- Versions et droits.
SELECT ok(to_regprocedure('public.bank_reconciliation_post_v8(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[])') IS NULL,
 'post v8 dropped in the same migration');
SELECT ok(NOT has_function_privilege('anon','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE')
 AND NOT has_function_privilege('public','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE')
 AND has_function_privilege('authenticated','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE'),
 'post v9 denies anon and PUBLIC, allows authenticated');

-- Refus, sans écriture.
SELECT throws_ok($q$SELECT pg_temp.settle(-13368,0)$q$,'22023','negative_actual_fee',
 'without a declared sale, a payout above recorded sales is still refused');
SELECT throws_ok($q$SELECT pg_temp.settle(16632,-30000)$q$,'22023','negative_unrecorded_sale','negative declared sale refused');
SELECT throws_ok($q$SELECT pg_temp.settle(0,30000,'fee',2)$q$,'22023','unrecorded_sale_settlement_only',
 'a declared sale only exists on a card / QRIS settlement');
SELECT throws_ok($q$SELECT pg_temp.settle(10000,30000)$q$,'22023','settlement_net_mismatch',
 'bank must equal recorded sales plus declared sale minus fee');
SELECT throws_ok($q$SELECT pg_temp.settle(2952000+2965369-2965368,2965369)$q$,'22023','unrecorded_sale_amount_invalid',
 'a declared sale never exceeds the payout itself');
SELECT is((SELECT count(*)::int FROM public.bank_reconciliation_entries e,uns_fixture f WHERE e.reconciliation_id=f.rec),0,
 'refusals post nothing');

-- Le versement du 13 : 2 952 000 saisis + 30 000 non saisis − 16 632 de frais.
UPDATE uns_fixture SET posted=pg_temp.settle(16632,30000);
SELECT ok((SELECT (posted->>'ok')::boolean FROM uns_fixture),'payout settled with the declared sale');
SELECT is((SELECT (posted->>'unrecorded_sale')::numeric FROM uns_fixture),30000::numeric,'declared sale returned');
SELECT is((SELECT (posted->>'unrecorded_sale_tax')::numeric FROM uns_fixture),
 public.round_idr(30000*public.current_pb1_rate()/(1+public.current_pb1_rate())),'PB1 included at the current rate, rounded like the till');
SELECT ok((SELECT total_debit=total_credit AND total_debit=2965368+16632 FROM public.journal_entries j,uns_fixture f
 WHERE j.id=(f.posted->>'je_id')::uuid),'journal entry balanced: bank + fee = recorded sales + declared sale');
SELECT is((SELECT jsonb_object_agg(a.code,l.debit-l.credit) FROM public.journal_entry_lines l JOIN public.accounts a ON a.id=l.account_id,
 uns_fixture f WHERE l.journal_entry_id=(f.posted->>'je_id')::uuid AND a.code IN ('1113','1115','4100','2110')),
 jsonb_build_object('1113',2965368.00,'1115',-2952000.00,
  '4100',-(30000-public.round_idr(30000*public.current_pb1_rate()/(1+public.current_pb1_rate()))),
  '2110',-public.round_idr(30000*public.current_pb1_rate()/(1+public.current_pb1_rate()))),
 'bank debited, QRIS clearing credited, declared sale credited to 4100 and PB1 to 2110');
SELECT is((SELECT l.debit FROM public.journal_entry_lines l,uns_fixture f WHERE l.journal_entry_id=(f.posted->>'je_id')::uuid
 AND l.account_id=f.expense),16632.00,'actual fee charged to the chosen expense account');
SELECT is((SELECT e.unrecorded_sale_amount FROM public.bank_reconciliation_entries e,uns_fixture f WHERE e.id=(f.posted->>'entry_id')::uuid),
 30000::numeric,'declared sale recorded on the bank entry');
SELECT ok((SELECT count(*)=0 FROM public.orders o WHERE o.created_at>=now()),'no order is created for the declared sale');
SELECT throws_ok($q$UPDATE public.bank_reconciliation_entries e SET kind='fee' FROM uns_fixture f WHERE e.id=(f.posted->>'entry_id')::uuid$q$,
 '23514',NULL,'the table refuses a declared sale outside a settlement');

-- Contre-passation (ADR-057) : la vente déclarée est contre-passée avec le reste.
UPDATE uns_fixture SET reversed=public.bank_reconciliation_reverse_entry_v1((posted->>'entry_id')::uuid,'Declared sale was wrong','285741',gen_random_uuid());
SELECT ok((SELECT (reversed->>'ok')::boolean FROM uns_fixture),'entry with a declared sale can be reversed');
SELECT is((SELECT count(*)::int FROM public.journal_entry_lines o JOIN uns_fixture f ON o.journal_entry_id=(f.posted->>'je_id')::uuid
 JOIN public.journal_entry_lines n ON n.journal_entry_id=(f.reversed->>'je_id')::uuid AND n.account_id=o.account_id
  AND n.debit=o.credit AND n.credit=o.debit),
 (SELECT count(*)::int FROM public.journal_entry_lines l,uns_fixture f WHERE l.journal_entry_id=(f.posted->>'je_id')::uuid),
 'every line mirrored, revenue and PB1 included');

SELECT * FROM finish();
ROLLBACK;
