-- Rapprochement : écart d'arrondi de moins d'un rupiah, porté au compte 4960.
-- Cas réel : un paiement fournisseur saisi 948 603,59 ; la banque a payé 948 603.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(19);
CREATE TEMP TABLE rnd_fixture(actor uuid,bank uuid,expense uuid,rounding uuid,rec uuid,
 bank_ids uuid[],gl_out uuid[],gl_in uuid[],out_result jsonb,in_result jsonb);
DO $$ DECLARE a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();b uuid;exp uuid;inc uuid;r jsonb;v jsonb;BEGIN
 INSERT INTO auth.users(id) VALUES(a);
 INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
 VALUES(p,a,'RND-'||left(p::text,8),'Bank rounding fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
 PERFORM pg_temp.authenticate_pin(a);
 SELECT id INTO b FROM public.accounts WHERE code='1113';
 SELECT id INTO exp FROM public.accounts WHERE account_class=6 AND is_active AND is_postable AND deleted_at IS NULL ORDER BY code LIMIT 1;
 SELECT id INTO inc FROM public.accounts WHERE account_class=4 AND is_active AND is_postable AND deleted_at IS NULL AND code<>'4960' ORDER BY code LIMIT 1;
 INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES('2096-03-01','2096-03-31','open','Rounding pgTAP');
 r:=public.bank_reconciliation_import_v2(jsonb_build_object('account_id',b,'period_start','2096-03-01','period_end','2096-03-31',
  'currency','IDR','source_sha256',repeat('e',64),'sheet_name','Sheet1','file_name','rounding.csv','rows',jsonb_build_array(
   jsonb_build_object('source_row',2,'date','2096-03-14','amount',-948603,'description','Supplier transfer','reference','RND-A'),
   jsonb_build_object('source_row',3,'date','2096-03-15','amount',120001,'description','Customer transfer','reference','RND-B'))),gen_random_uuid(),true);
 -- Sortie : le grand livre a 948 603,59 ; la banque a payé 0,59 de moins.
 v:=public.create_manual_je_v2('Supplier payment with cents','2096-03-14',jsonb_build_array(
  jsonb_build_object('account_id',exp,'debit',948603.59,'credit',0),jsonb_build_object('account_id',b,'debit',0,'credit',948603.59)),'285741');
 UPDATE public.journal_entries SET reference_type='purchase_payment',reference_id=gen_random_uuid() WHERE id=(v->>'je_id')::uuid;
 INSERT INTO rnd_fixture(actor,bank,expense,rounding,rec,bank_ids,gl_out)
 SELECT p,b,exp,(SELECT id FROM public.accounts WHERE code='4960'),(r->>'reconciliation_id')::uuid,
  (SELECT array_agg(id ORDER BY ordinal) FROM public.bank_statement_lines WHERE reconciliation_id=(r->>'reconciliation_id')::uuid),
  (SELECT array_agg(id) FROM public.journal_entry_lines WHERE journal_entry_id=(v->>'je_id')::uuid AND account_id=b);
 -- Entrée : le grand livre a 120 000,60 ; la banque a reçu 0,40 de plus.
 v:=public.create_manual_je_v2('Customer receipt with cents','2096-03-15',jsonb_build_array(
  jsonb_build_object('account_id',b,'debit',120000.60,'credit',0),jsonb_build_object('account_id',inc,'debit',0,'credit',120000.60)),'285741');
 UPDATE public.journal_entries SET reference_type='b2b_payment',reference_id=gen_random_uuid() WHERE id=(v->>'je_id')::uuid;
 UPDATE rnd_fixture SET gl_in=(SELECT array_agg(id) FROM public.journal_entry_lines WHERE journal_entry_id=(v->>'je_id')::uuid AND account_id=b);
END $$;
CREATE FUNCTION pg_temp.rnd_post(p_bank_index integer,p_gl uuid[],p_fee numeric,p_counter uuid DEFAULT NULL,
 p_key uuid DEFAULT gen_random_uuid(),p_pin text DEFAULT '285741') RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.bank_reconciliation_post_v9(rec,ARRAY[bank_ids[p_bank_index]],'{}',p_counter,p_fee,'2096-03-15',
  'Rounding difference',p_pin,p_key,'rounding',p_gl) FROM rnd_fixture;
$$;

SELECT ok(EXISTS(SELECT 1 FROM public.accounts WHERE code='4960' AND name='Rounding differences' AND account_class=4
 AND is_postable AND is_active),'account 4960 Rounding differences exists and is postable');
SELECT ok(to_regprocedure('public.bank_reconciliation_post_v6(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[])') IS NULL,
 'post v6 dropped');
SELECT ok(NOT has_function_privilege('anon','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE')
 AND NOT has_function_privilege('public','public.bank_reconciliation_post_v9(uuid,uuid[],uuid[],uuid,numeric,date,text,text,uuid,text,uuid[],numeric)','EXECUTE'),
 'post v8 denies anon and PUBLIC');
SELECT throws_ok($q$SELECT pg_temp.rnd_post(1,(SELECT gl_out FROM rnd_fixture),0.58)$q$,'22023','rounding_amount_mismatch',
 'declared rounding must equal the exact gap');
SELECT throws_ok($q$SELECT pg_temp.rnd_post(1,'{}',0.59)$q$,'22023','net_fee_sources_required','rounding needs ledger sources');
SELECT throws_ok($q$SELECT pg_temp.rnd_post(1,(SELECT gl_out FROM rnd_fixture),0.59,(SELECT expense FROM rnd_fixture))$q$,'22023',
 'rounding_account_required','rounding counterparty is imposed, never chosen');
SELECT throws_ok($q$SELECT pg_temp.rnd_post(2,(SELECT gl_out FROM rnd_fixture),0.59)$q$,'22023','net_fee_sign_mismatch',
 'an inflow never rounds against an outflow');
SELECT is(pg_temp.rnd_post(1,(SELECT gl_out FROM rnd_fixture),0.59,NULL,gen_random_uuid(),'999999')->>'error','invalid_pin',
 'invalid PIN is a committable refusal');

UPDATE rnd_fixture SET out_result=pg_temp.rnd_post(1,gl_out,0.59);
SELECT ok((SELECT (out_result->>'ok')::boolean FROM rnd_fixture),'outflow rounding posted');
SELECT is((SELECT sum(l.debit-l.credit) FROM public.journal_entry_lines l,rnd_fixture f
 WHERE l.journal_entry_id=(f.out_result->>'je_id')::uuid AND l.account_id=f.bank),0.59::numeric,
 'bank paid less: the bank is debited by the gap');
SELECT is((SELECT sum(l.credit-l.debit) FROM public.journal_entry_lines l,rnd_fixture f
 WHERE l.journal_entry_id=(f.out_result->>'je_id')::uuid AND l.account_id=f.rounding),0.59::numeric,
 'the gap is a rounding gain on 4960');
SELECT is((SELECT count(*)::int FROM public.journal_entry_lines l,rnd_fixture f WHERE l.journal_entry_id=(f.out_result->>'je_id')::uuid),2,
 'only the bank and 4960 lines are emitted');
SELECT is((SELECT cardinality(m.gl_line_ids) FROM public.bank_reconciliation_matches m,rnd_fixture f
 WHERE m.id=(f.out_result->>'match_id')::uuid),2,'bank row matched with the payment line and the rounding line');
SELECT is((SELECT kind||':'||fee_amount FROM public.bank_reconciliation_entries e,rnd_fixture f
 WHERE e.id=(f.out_result->>'entry_id')::uuid),'rounding:0.59','entry recorded as rounding with its absolute gap');
SELECT throws_ok($q$SELECT pg_temp.rnd_post(1,(SELECT gl_out FROM rnd_fixture),0.59)$q$,'22023','bank_line_unavailable_for_posting',
 'the same bank row cannot round twice');

UPDATE rnd_fixture SET in_result=pg_temp.rnd_post(2,gl_in,0.40);
SELECT ok((SELECT (in_result->>'ok')::boolean FROM rnd_fixture),'inflow rounding posted');
SELECT is((SELECT sum(l.debit-l.credit) FROM public.journal_entry_lines l,rnd_fixture f
 WHERE l.journal_entry_id=(f.in_result->>'je_id')::uuid AND l.account_id=f.bank),0.40::numeric,
 'bank received more: the bank is debited by the gap');
SELECT is((SELECT sum(l.credit-l.debit) FROM public.journal_entry_lines l,rnd_fixture f
 WHERE l.journal_entry_id=(f.in_result->>'je_id')::uuid AND l.account_id=f.rounding),0.40::numeric,
 'inflow gap is also credited to 4960');
SELECT throws_ok($q$SELECT public.bank_reconciliation_post_v9(rec,ARRAY[bank_ids[1]],'{}',NULL,1,'2096-03-15','Too big',
 '285741',gen_random_uuid(),'rounding',gl_out) FROM rnd_fixture$q$,'22023','bank_line_unavailable_for_posting',
 'a used bank row stays unavailable whatever the declared gap');
SELECT * FROM finish();
ROLLBACK;
