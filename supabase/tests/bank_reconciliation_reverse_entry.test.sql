-- ADR-057 : une écriture du rapprochement se contre-passe et rend ses lignes.
-- Scénario de production du 2026-12-06 : un frais posté à tort, son
-- association retirée, puis la même ligne de relevé refusée pour toujours.
BEGIN;
\ir helpers/pin_session.sql
SELECT no_plan();
CREATE TEMP TABLE rev_fixture(actor uuid,bank uuid,expense uuid,rec uuid,bank_ids uuid[],gl_ids uuid[],
 posted jsonb,reversed jsonb);
CREATE TEMP TABLE rev_sources(id uuid);
DO $$ DECLARE a uuid:=gen_random_uuid();p uuid:=gen_random_uuid();b uuid;inc uuid;exp uuid;v jsonb;r jsonb;BEGIN
 INSERT INTO auth.users(id) VALUES(a);
 INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
 VALUES(p,a,'REV-'||left(p::text,8),'Bank reversal fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
 PERFORM pg_temp.authenticate_pin(a);
 SELECT id INTO b FROM public.accounts WHERE code='1113';
 SELECT id INTO inc FROM public.accounts WHERE account_class=4 AND is_active AND is_postable AND deleted_at IS NULL ORDER BY code LIMIT 1;
 SELECT id INTO exp FROM public.accounts WHERE account_class=6 AND is_active AND is_postable AND deleted_at IS NULL ORDER BY code LIMIT 1;
 INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES('2097-02-01','2097-02-28','open','Bank reversal pgTAP');
 IF NOT EXISTS(SELECT 1 FROM public.fiscal_periods WHERE CURRENT_DATE BETWEEN period_start AND period_end) THEN
  INSERT INTO public.fiscal_periods(period_start,period_end,status,notes)
  VALUES(date_trunc('month',CURRENT_DATE)::date,(date_trunc('month',CURRENT_DATE)+interval '1 month -1 day')::date,'open','Bank reversal pgTAP today');
 END IF;
 r:=public.bank_reconciliation_import_v2(jsonb_build_object('account_id',b,'period_start','2097-02-01','period_end','2097-02-28',
  'currency','IDR','source_sha256',repeat('e',64),'sheet_name','Sheet1','file_name','reverse.csv','rows',jsonb_build_array(
   jsonb_build_object('source_row',2,'date','2097-02-05','amount',98000,'description','B2B gross100000 net98000','reference','REV-A'))),
  gen_random_uuid(),true);
 INSERT INTO rev_fixture SELECT p,b,exp,(r->>'reconciliation_id')::uuid,
  (SELECT array_agg(id ORDER BY ordinal) FROM public.bank_statement_lines WHERE reconciliation_id=(r->>'reconciliation_id')::uuid),'{}',NULL,NULL;
 v:=public.create_manual_je_v2('B2B gross payment','2097-02-02',jsonb_build_array(
  jsonb_build_object('account_id',b,'debit',100000,'credit',0),jsonb_build_object('account_id',inc,'debit',0,'credit',100000)),'285741');
 UPDATE public.journal_entries SET reference_type='b2b_payment',reference_id=gen_random_uuid() WHERE id=(v->>'je_id')::uuid;
 INSERT INTO rev_sources SELECT id FROM public.journal_entry_lines WHERE journal_entry_id=(v->>'je_id')::uuid AND account_id=b;
 UPDATE rev_fixture SET gl_ids=(SELECT array_agg(id ORDER BY id) FROM rev_sources);
END $$;
CREATE FUNCTION pg_temp.post_fee(p_key uuid) RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.bank_reconciliation_post_v8(rec,bank_ids,'{}',expense,2000,'2097-02-05',
  'Fee on banked B2B payment','285741',p_key,'net_fee',gl_ids) FROM rev_fixture;
$$;
CREATE FUNCTION pg_temp.reverse(p_key uuid DEFAULT 'be020000-0000-4000-a000-000000000001',p_reason text DEFAULT 'Fee posted by mistake',
 p_pin text DEFAULT '285741') RETURNS jsonb LANGUAGE sql AS $$
 SELECT public.bank_reconciliation_reverse_entry_v1((posted->>'entry_id')::uuid,p_reason,p_pin,p_key) FROM rev_fixture;
$$;

SELECT ok(to_regprocedure('public.bank_reconciliation_finalize_v4(uuid,jsonb,uuid)') IS NULL
 AND to_regprocedure('public.bank_reconciliation_unmatch_v1(uuid,text,uuid)') IS NULL,'replaced versions dropped');
SELECT ok(NOT has_function_privilege('anon','public.bank_reconciliation_reverse_entry_v1(uuid,text,text,uuid)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_finalize_v5(uuid,jsonb,uuid)','EXECUTE')
 AND NOT has_function_privilege('anon','public.bank_reconciliation_unmatch_v2(uuid,text,uuid)','EXECUTE'),
 'new bank endpoints deny anon including PUBLIC inheritance');
SELECT ok(has_function_privilege('authenticated','public.bank_reconciliation_reverse_entry_v1(uuid,text,text,uuid)','EXECUTE'),
 'reversal callable by authenticated, permission checked in body');
SELECT throws_ok($q$INSERT INTO public.bank_reconciliation_matches(reconciliation_id,bank_line_ids,gl_line_ids,amount,created_by)
 SELECT rec,'{}',gl_ids,1,actor FROM rev_fixture$q$,'23514',NULL,'a match without bank lines must be zero');

-- Le piège d'origine : frais posté, association retirée, ligne bloquée.
UPDATE rev_fixture SET posted=pg_temp.post_fee(gen_random_uuid());
SELECT ok((SELECT (posted->>'ok')::boolean FROM rev_fixture),'mistaken fee posted');
SELECT public.bank_reconciliation_unmatch_v2((posted->>'match_id')::uuid,'Wrong fee association',gen_random_uuid()) FROM rev_fixture;
SELECT throws_ok($q$SELECT pg_temp.post_fee(gen_random_uuid())$q$,'22023','bank_line_unavailable_for_posting',
 'before reversal the bank line stays reserved after unmatch');

-- Refus sans effet.
SELECT throws_ok($q$SELECT pg_temp.reverse(gen_random_uuid(),'no')$q$,'22023','reason_required','reversal reason required');
SELECT throws_ok($q$SELECT public.bank_reconciliation_reverse_entry_v1(gen_random_uuid(),'Unknown entry','285741',gen_random_uuid())$q$,
 'P0002','bank_entry_not_found','unknown entry refused');
SELECT is(pg_temp.reverse(gen_random_uuid(),'Fee posted by mistake','999999')->>'error','invalid_pin','invalid PIN is a committable refusal');
SELECT is((SELECT count(*)::int FROM public.bank_reconciliation_entry_bank_claims c,rev_fixture f WHERE c.bank_line_id=ANY(f.bank_ids)),1,
 'PIN failure releases nothing');

-- Contre-passation.
UPDATE rev_fixture SET reversed=pg_temp.reverse();
SELECT ok((SELECT (reversed->>'ok')::boolean FROM rev_fixture),'bank entry reversed');
SELECT is((SELECT j.entry_date FROM public.journal_entries j,rev_fixture f WHERE j.id=(f.reversed->>'je_id')::uuid),CURRENT_DATE,
 'reversal dated today (ADR-052)');
SELECT is((SELECT count(*)::int FROM public.journal_entry_lines o JOIN rev_fixture f ON o.journal_entry_id=(f.posted->>'je_id')::uuid
 JOIN public.journal_entry_lines n ON n.journal_entry_id=(f.reversed->>'je_id')::uuid AND n.account_id=o.account_id
  AND n.debit=o.credit AND n.credit=o.debit),2,'every original line mirrored');
SELECT ok((SELECT o.metadata->>'reversed_by'=(f.reversed->>'je_id') AND n.metadata->>'reverses'=(f.posted->>'je_id')
 FROM public.journal_entries o,public.journal_entries n,rev_fixture f
 WHERE o.id=(f.posted->>'je_id')::uuid AND n.id=(f.reversed->>'je_id')::uuid),'original and reversal linked both ways');
SELECT ok((SELECT e.reversed_at IS NOT NULL AND e.reversed_by=f.actor AND e.reversal_reason='Fee posted by mistake'
 AND e.reversal_journal_entry_id=(f.reversed->>'je_id')::uuid AND e.reversal_match_id=(f.reversed->>'match_id')::uuid
 FROM public.bank_reconciliation_entries e,rev_fixture f WHERE e.id=(f.posted->>'entry_id')::uuid),'entry records the reversal');
SELECT is((SELECT count(*)::int FROM public.bank_reconciliation_entry_bank_claims c,rev_fixture f WHERE c.bank_line_id=ANY(f.bank_ids))
 +(SELECT count(*)::int FROM public.bank_reconciliation_net_fee_claims c WHERE c.gl_line_id IN(SELECT id FROM rev_sources)),0,
 'bank line and bank sources released');
SELECT ok((SELECT m.amount=0 AND cardinality(m.bank_line_ids)=0 AND cardinality(m.gl_line_ids)=2 AND m.removed_at IS NULL
 FROM public.bank_reconciliation_matches m,rev_fixture f WHERE m.id=(f.reversed->>'match_id')::uuid),
 'original bank line and its reversal explained by a zero match');
SELECT is((SELECT sum(l.debit-l.credit) FROM public.journal_entry_lines l JOIN public.bank_reconciliation_gl_claims c ON c.gl_line_id=l.id
 ,rev_fixture f WHERE c.match_id=(f.reversed->>'match_id')::uuid),0::numeric,'zero match nets to nothing on the bank account');
SELECT ok((SELECT a.actor_id=f.actor FROM public.audit_logs a,rev_fixture f WHERE a.entity_id=f.rec AND a.action='accounting.bank.entry_reversed'),
 'reversal audited with the profile actor');

-- Rejeu, doublon et verrous.
SELECT ok((pg_temp.reverse()->>'idempotent_replay')::boolean,'same key replays the first reversal');
SELECT throws_ok($q$SELECT pg_temp.reverse(gen_random_uuid())$q$,'22023','bank_entry_already_reversed','a bank entry reverses once');
SELECT throws_ok($q$SELECT public.bank_reconciliation_unmatch_v2((reversed->>'match_id')::uuid,'Try to undo',gen_random_uuid()) FROM rev_fixture$q$,
 '22023','match_reversal_locked','reversal match cannot be removed');
SELECT throws_ok($q$SELECT public.reverse_manual_je_v1((posted->>'je_id')::uuid,'Second reversal','285741',gen_random_uuid()) FROM rev_fixture$q$,
 'P0001','journal_entry_already_reversed','manual reversal cannot reverse it again');

-- Le correctif : la même ligne et les mêmes sources se postent de nouveau.
SELECT ok((pg_temp.post_fee(gen_random_uuid())->>'ok')::boolean,'released bank line and sources accept a new posting');

-- Retrait automatique d'une association encore active.
DO $$ DECLARE r jsonb;BEGIN
 SELECT public.bank_reconciliation_reverse_entry_v1(e.id,'Second mistake','285741',gen_random_uuid()) INTO r
 FROM public.bank_reconciliation_entries e,rev_fixture f WHERE e.reconciliation_id=f.rec AND e.reversed_at IS NULL;
 UPDATE rev_fixture SET reversed=r;
END $$;
SELECT ok((SELECT m.removed_at IS NOT NULL AND m.removal_reason LIKE 'Bank entry reversed:%'
 FROM public.bank_reconciliation_matches m,rev_fixture f WHERE m.id=(f.reversed->>'released_match_id')::uuid),
 'active association removed with the reversal');
SELECT is((SELECT count(*)::int FROM public.bank_reconciliation_bank_claims c,rev_fixture f WHERE c.bank_line_id=ANY(f.bank_ids)),0,
 'bank line open again after reversing an active entry');

-- Finalisation : les deux liaisons nulles (contre-passations datées du jour,
-- donc avant la période 2097) n'ont rien à reporter. Solde d'ouverture attendu :
-- le grand livre avant la période, moins ce que relient ce relevé ou un suivant.
UPDATE rev_fixture SET posted=pg_temp.post_fee(gen_random_uuid());
SELECT ok((SELECT (posted->>'ok')::boolean FROM rev_fixture),'third fee posted on the freed line');
DO $$ DECLARE o numeric;BEGIN
 SELECT coalesce(sum(l.debit-l.credit),0) INTO o FROM public.journal_entry_lines l
 JOIN public.journal_entries j ON j.id=l.journal_entry_id,rev_fixture f
 WHERE l.account_id=f.bank AND public._bank_gl_effective(j.status,j.reference_type,j.reference_id) AND j.entry_date<'2097-02-01'
  AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliation_gl_claims c JOIN public.bank_reconciliation_matches m ON m.id=c.match_id
   JOIN public.bank_reconciliations r ON r.id=m.reconciliation_id WHERE c.gl_line_id=l.id AND r.period_end>='2097-02-01');
 PERFORM public.bank_reconciliation_balances_v2(f.rec,o,o+98000,gen_random_uuid()) FROM rev_fixture f;
END $$;
SELECT is((SELECT public.bank_reconciliation_finalize_v5(rec,'[]',gen_random_uuid())->>'status' FROM rev_fixture),'finalized',
 'statement with zero reversal matches finalizes without transit');

-- Une liaison figée dans un relevé finalisé ne se retire pas : l'écriture
-- est rattachée ici à un relevé brouillon ultérieur pour exercer la garde.
DO $$ DECLARE r jsonb;BEGIN
 INSERT INTO public.fiscal_periods(period_start,period_end,status,notes) VALUES('2097-04-01','2097-04-30','open','Bank reversal pgTAP');
 SELECT public.bank_reconciliation_import_v2(jsonb_build_object('account_id',f.bank,'period_start','2097-04-01','period_end','2097-04-30',
  'currency','IDR','source_sha256',repeat('d',64),'sheet_name','Sheet1','file_name','reverse-next.csv','rows',jsonb_build_array(
   jsonb_build_object('source_row',2,'date','2097-04-03','amount',1,'description','Next statement line','reference','REV-B'))),
  gen_random_uuid(),true) INTO r FROM rev_fixture f;
 UPDATE public.bank_reconciliation_entries e SET reconciliation_id=(r->>'reconciliation_id')::uuid
 FROM rev_fixture f WHERE e.id=(f.posted->>'entry_id')::uuid;
END $$;
SELECT throws_ok($q$SELECT public.bank_reconciliation_reverse_entry_v1((posted->>'entry_id')::uuid,'Too late',
 '285741',gen_random_uuid()) FROM rev_fixture$q$,'22023','bank_entry_match_finalized',
 'a match frozen by a finalized statement blocks the reversal');
SELECT is((SELECT count(*)::int FROM public.journal_entries j,rev_fixture f WHERE j.metadata->>'reverses'=(f.posted->>'je_id')),0,
 'refused reversal posts no journal entry');
SELECT * FROM finish();
ROLLBACK;
