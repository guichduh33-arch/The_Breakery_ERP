-- Rapprochement bancaire : contrepartie des écritures (detail_v4) et
-- suggestions selon les règles d'ADR-061 (suggestions_v2).
-- Fixtures jetables en 2093 ; aucune donnée réelle, aucune transaction persistée.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(11);
CREATE TEMP TABLE am_fixture(auth_id uuid,actor uuid,bank uuid,income uuid,opening numeric,rec uuid,customer uuid);
CREATE TEMP TABLE am_gl(label text PRIMARY KEY,id uuid,je_id uuid);
DO $$ DECLARE a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();BEGIN
 INSERT INTO auth.users(id) VALUES(a);
 INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
 VALUES(p,a,'BAM-'||left(p::text,8),'Bank auto match fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
 PERFORM pg_temp.authenticate_pin(a);
 INSERT INTO am_fixture(auth_id,actor,bank,income,opening)
 SELECT a,p,(SELECT id FROM public.accounts WHERE code='1113'),
  (SELECT id FROM public.accounts WHERE account_class=4 AND is_active AND is_postable AND deleted_at IS NULL AND code<>'4960' ORDER BY code LIMIT 1),
  (SELECT coalesce(sum(l.debit-l.credit),0) FROM public.journal_entry_lines l JOIN public.journal_entries j ON j.id=l.journal_entry_id
   JOIN public.accounts ac ON ac.id=l.account_id WHERE ac.code='1113' AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<'2093-01-01');
END $$;
INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES
 ('2092-12-01','2092-12-31','open','Bank auto match pgTAP'),('2093-01-01','2093-01-31','open','Bank auto match pgTAP');
-- exact40   : livre et banque le 10 janvier.
-- shift70   : livre le 4 janvier, banque le 7 (3 jours).
-- far90     : livre le 2 janvier, banque le 20 (au-delà de 5 jours).
-- twin15a/b : deux écritures de 15 le 14 janvier pour une seule ligne bancaire.
DO $$ DECLARE f record;v jsonb;spec record;BEGIN
 SELECT * INTO f FROM am_fixture;
 FOR spec IN SELECT * FROM (VALUES('exact40',40::numeric,'2093-01-10'::date),('shift70',70,'2093-01-04'),('far90',90,'2093-01-02'),
   ('twin15a',15,'2093-01-14'),('twin15b',15,'2093-01-14')) s(label,amount,d) LOOP
  v:=public.create_manual_je_v2('Auto match fixture '||spec.label,spec.d,jsonb_build_array(
   jsonb_build_object('account_id',f.bank,'debit',spec.amount,'credit',0),
   jsonb_build_object('account_id',f.income,'debit',0,'credit',spec.amount)),'285741');
  INSERT INTO am_gl SELECT spec.label,l.id,l.journal_entry_id FROM public.journal_entry_lines l
   WHERE l.journal_entry_id=(v->>'je_id')::uuid AND l.account_id=f.bank;
 END LOOP;
END $$;
-- Contrepartie : le règlement B2B rattache l'écriture exact40 à un client.
UPDATE am_fixture SET customer=gen_random_uuid();
INSERT INTO public.customers(id,name,b2b_company_name) SELECT customer,'Auto match person','Auto Match Company' FROM am_fixture;
DO $$ DECLARE f record;pay uuid:=gen_random_uuid();BEGIN
 SELECT * INTO f FROM am_fixture;
 INSERT INTO public.b2b_payments(id,payment_number,customer_id,amount,method,created_by)
 VALUES(pay,'BAM-'||left(pay::text,8),f.customer,40,'transfer',f.actor);
 UPDATE public.journal_entries SET reference_type='b2b_payment',reference_id=pay WHERE id=(SELECT je_id FROM am_gl WHERE label='exact40');
END $$;
UPDATE am_fixture SET rec=(public.bank_reconciliation_import_v2(jsonb_build_object('account_id',bank,'period_start','2093-01-01',
 'period_end','2093-01-31','currency','IDR','opening_balance',opening,'closing_balance',opening+215,'source_sha256',repeat('e',64),
 'sheet_name','Sheet1','file_name','jan2093.csv','rows',jsonb_build_array(
  jsonb_build_object('source_row',2,'date','2093-01-07','amount',70,'description','Transfer shifted'),
  jsonb_build_object('source_row',3,'date','2093-01-10','amount',40,'description','Transfer exact'),
  jsonb_build_object('source_row',4,'date','2093-01-14','amount',15,'description','Transfer ambiguous'),
  jsonb_build_object('source_row',5,'date','2093-01-20','amount',90,'description','Transfer far'))),gen_random_uuid(),true)->>'reconciliation_id')::uuid;
CREATE FUNCTION pg_temp.suggestion(p_label text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT x FROM jsonb_array_elements(public.bank_reconciliation_suggestions_v2((SELECT rec FROM am_fixture),0,100)->'items') x
 WHERE x->'gl_line_ids' ? (SELECT id::text FROM am_gl WHERE label=p_label);
$$;
CREATE FUNCTION pg_temp.gl(p_label text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT x FROM jsonb_array_elements(public.bank_reconciliation_detail_v4((SELECT rec FROM am_fixture),0,NULL,100,0)->'gl_lines') x
 WHERE x->>'id'=(SELECT id::text FROM am_gl WHERE label=p_label);
$$;

-- Versions et droits.
SELECT ok(to_regprocedure('public.bank_reconciliation_detail_v3(uuid,bigint,uuid,integer,integer)') IS NULL
 AND to_regprocedure('public.bank_reconciliation_suggestions_v1(uuid,bigint,integer)') IS NULL,
 'previous detail and suggestions versions are dropped');
SELECT ok(NOT has_function_privilege('anon','public.bank_reconciliation_detail_v4(uuid,bigint,uuid,integer,integer)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_suggestions_v2(uuid,bigint,integer)','EXECUTE')
 AND NOT has_function_privilege('anon','public._bank_gl_counterparty_v1(text,uuid)','EXECUTE')
 AND NOT has_function_privilege('authenticated','public._bank_gl_counterparty_v1(text,uuid)','EXECUTE'),
 'anon cannot execute the new functions and the counterparty helper stays internal');

-- Contrepartie.
SELECT is((SELECT pg_temp.gl('exact40')->>'counterparty'),'Auto Match Company','the B2B company name is the ledger counterparty');
SELECT is((SELECT pg_temp.gl('exact40')->>'counterparty_kind'),'customer','the counterparty is flagged as a customer');
SELECT ok((SELECT pg_temp.gl('shift70')->'counterparty')='null'::jsonb,'a manual entry carries no counterparty');

-- Suggestions.
SELECT is((SELECT pg_temp.suggestion('exact40')->>'rule'),'exact','same day and amount is an exact suggestion');
SELECT is((SELECT pg_temp.suggestion('exact40')->>'label'),'Auto Match Company (' || (SELECT j.entry_number FROM public.journal_entries j
 WHERE j.id=(SELECT je_id FROM am_gl WHERE label='exact40')) || ')','the suggestion names the counterparty and the entry');
SELECT is((SELECT pg_temp.suggestion('shift70')->>'rule'),'date_shift','a 3-day gap is suggested as a date shift');
SELECT ok((SELECT pg_temp.suggestion('far90')) IS NULL,'an 18-day gap is not suggested');
SELECT ok((SELECT pg_temp.suggestion('twin15a')) IS NULL AND (SELECT pg_temp.suggestion('twin15b')) IS NULL,
 'two ledger candidates for one bank line suppress the suggestion');
SELECT is((SELECT count(*)::int FROM public.bank_reconciliation_matches WHERE reconciliation_id=(SELECT rec FROM am_fixture)),
 0,'reading suggestions links nothing');
SELECT * FROM finish();
ROLLBACK;
