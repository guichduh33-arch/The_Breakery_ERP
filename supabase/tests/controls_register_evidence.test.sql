-- Scénarios synthétiques uniquement, transaction annulée sur DEV réservé.
BEGIN;
SET LOCAL timezone='Asia/Makassar';
SELECT no_plan();
SELECT ok(NOT has_function_privilege('anon','public.controls_register_v1(date,text)','EXECUTE'), 'anonymous denied');
SELECT ok(NOT has_function_privilege('service_role','public.controls_register_v1(date,text)','EXECUTE'), 'service role denied');
SELECT ok(has_function_privilege('authenticated','public.controls_register_v1(date,text)','EXECUTE'), 'owner path granted');
SELECT ok((SELECT provolatile='s' AND prosecdef FROM pg_proc
  WHERE oid='public.controls_register_v1(date,text)'::regprocedure), 'stable definer');

CREATE TEMP TABLE register_checks(label text, passed boolean);
DO $fixture$
DECLARE
  owner_id uuid := gen_random_uuid(); uid uuid := gen_random_uuid(); sid uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid(); other_uid uuid := gen_random_uuid(); other_sid uuid := gen_random_uuid();
  synthetic_pin text := (100000+floor(random()*900000)::int)::text;
  claims jsonb; shift_id uuid; sale uuid; mirror uuid; audit_id bigint; v_key text; r_key text;
  d date := current_date; finding jsonb; doc jsonb; note_id uuid; stamp timestamptz := current_date::timestamptz;
  alt uuid; extra uuid; posted uuid; source_je uuid; item_id uuid; served uuid := gen_random_uuid();
  ledger numeric; scenario text; due numeric; old_report jsonb; before_state jsonb; after_state jsonb;
  prior jsonb; after_read jsonb; n int; delay_s int;
BEGIN
  INSERT INTO auth.users(id) VALUES(uid),(other_uid);
  INSERT INTO public.user_profiles(id,auth_user_id,role_code,employee_code,full_name,pin_hash,is_active)
    VALUES(owner_id,uid,'SUPER_ADMIN','S-'||left(uid::text,8),'Synthetic owner',
      extensions.crypt(synthetic_pin,extensions.gen_salt('bf')),true),
      (other_id,other_uid,'ADMIN','S-'||left(other_uid::text,8),'Synthetic operator',
      extensions.crypt(synthetic_pin,extensions.gen_salt('bf')),true);
  INSERT INTO public.user_sessions(id,user_id,session_token_hash,device_type,permissions_snapshot,session_timeout_minutes)
    VALUES(sid,owner_id,gen_random_uuid()::text,'backoffice',ARRAY[]::text[],30),
      (other_sid,other_id,gen_random_uuid()::text,'backoffice',ARRAY[]::text[],30);
  claims := jsonb_build_object('role','authenticated','sub',uid,'session_id',sid,
    'exp',extract(epoch FROM now())+300,'app_metadata',jsonb_build_object('provider','pin'));
  PERFORM set_config('request.jwt.claim.sub',other_uid::text,true);
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('sub',other_uid,'session_id',other_sid))::text,true);
  BEGIN
    PERFORM public.controls_register_v1(d);
    RAISE EXCEPTION 'non-owner admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO register_checks VALUES('other role denied',SQLERRM='super_admin_only');
  END;
  PERFORM set_config('request.jwt.claim.sub',uid::text,true);
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('exp',0))::text,true);
  BEGIN
    PERFORM public.controls_register_v1(d);
    RAISE EXCEPTION 'expired session admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO register_checks VALUES('expired owner denied',SQLERRM='unauthenticated');
  END;
  PERFORM set_config('request.jwt.claims',claims::text,true);

  INSERT INTO public.pos_sessions(opened_by,opening_cash,status) VALUES(owner_id,0,'open') RETURNING id INTO shift_id;
  INSERT INTO public.pos_sessions(opened_by,opening_cash,status) VALUES(other_id,0,'open') RETURNING id INTO alt;
  INSERT INTO public.user_profiles(id,role_code,employee_code,full_name,pin_hash,is_active)
    VALUES(served,'CASHIER','S-'||left(served::text,8),'Synthetic server',
      extensions.crypt(synthetic_pin,extensions.gen_salt('bf')),true);

  FOREACH scenario IN ARRAY ARRAY['earlyVoid','earlyMirror','tabSettled','T04','T05','T06','T07','T08','journal900','twoTenders','taxRound','loyalty','T09','T13','T14','T15','T17','T18','T21','REV-05'] LOOP
    due := CASE WHEN scenario='T15' THEN 199999 ELSE 200000 END;
    INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
      subtotal,tax_amount,total,paid_at,created_at,outstanding_at,voided_at,voided_by,void_reason)
      VALUES('S-'||gen_random_uuid(),'take_out',CASE WHEN scenario='tabSettled' THEN 'voided'::public.order_status ELSE 'paid'::public.order_status END,'pos',shift_id,served,due,0,due,
        CASE WHEN scenario IN ('earlyVoid','tabSettled') THEN stamp+interval '1 hour' WHEN scenario='T21' THEN stamp ELSE stamp-interval '1 hour' END,
        stamp-interval '3 days',CASE WHEN scenario='T21' THEN stamp-interval '2 days' WHEN scenario='tabSettled' THEN stamp END,
        CASE WHEN scenario='tabSettled' THEN stamp END,CASE WHEN scenario='tabSettled' THEN owner_id END,CASE WHEN scenario='tabSettled' THEN 'Synthetic reversal' END)
      RETURNING id INTO sale;
    IF scenario='T04' THEN
      INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
        VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic prior partial',1000,other_id,owner_id,shift_id,false,stamp-interval '1 second') RETURNING id INTO mirror;
      r_key := 'Q3:refund:'||mirror;
    END IF;
    IF scenario NOT IN ('tabSettled','T07','journal900','twoTenders','taxRound','loyalty','T09','T14','T17','T18','T21','REV-05') THEN
      UPDATE public.orders SET status='voided',voided_at=stamp,voided_by=owner_id,void_reason='Synthetic void' WHERE id=sale;
    END IF;
    v_key := 'Q3:void:'||sale;
    IF scenario='T06' THEN
      doc := public.controls_register_v1(d,v_key);
      INSERT INTO register_checks VALUES ('T06 no mirror',doc->>'status'='Missing evidence' AND doc->'rules' ? 'REV-02');
      CONTINUE;
    END IF;
    IF scenario IN ('journal900','twoTenders','taxRound','loyalty','T09','T14','T17','T18','T21','REV-05') THEN
      IF scenario='REV-05' THEN
        INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
          VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic prior',due-500,other_id,owner_id,shift_id,false,stamp);
      END IF;
      INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at,tax_refunded,loyalty_redemption_restored_amount)
        VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic refund',1000,CASE WHEN scenario='T14' THEN owner_id ELSE other_id END,
          owner_id,alt,false,stamp+interval '1 second',CASE WHEN scenario='taxRound' THEN 1001 ELSE 0 END,
          CASE WHEN scenario='loyalty' THEN 150 ELSE 0 END) RETURNING id INTO mirror;
      INSERT INTO public.refund_payments(refund_id,method,amount)
        VALUES(mirror,'cash',CASE WHEN scenario='T09' THEN 900 ELSE 1000 END);
      INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES
        (owner_id,'order.refund','orders',sale,jsonb_build_object('refund_id',mirror,'tenders_count',CASE WHEN scenario='twoTenders' THEN 2 ELSE 1 END,
          'acting_cashier_id',CASE WHEN scenario='T14' THEN owner_id ELSE other_id END,'authorized_by',owner_id,'total_refunded',1000));
      r_key := 'Q3:refund:'||mirror;
      ledger := CASE scenario WHEN 'journal900' THEN 900 WHEN 'taxRound' THEN 1001 WHEN 'loyalty' THEN 1150 ELSE 1000 END;
      -- Les écritures de remboursement sont différées. Construire une preuve postée liée
      -- dans cette transaction annulée sans déclencher les autres fixtures incohérentes.
      INSERT INTO public.journal_entries(entry_number,entry_date,description,reference_type,reference_id,status,
        total_debit,total_credit,created_by) VALUES('S-'||gen_random_uuid(),d,'Synthetic reversal',
        'sale_refund',mirror,'posted',ledger,ledger,owner_id) RETURNING id INTO posted;
      INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description) VALUES
        (posted,public.resolve_mapping_account(CASE WHEN scenario='taxRound' THEN 'SALE_PB1_TAX' ELSE 'SALE_POS_REVENUE' END),
          CASE WHEN scenario='loyalty' THEN 1000 ELSE ledger END,0,'Synthetic debit'),
        (posted,public.resolve_mapping_account('SALE_PAYMENT_CASH'),0,least(ledger,1000),'Synthetic credit');
      IF scenario='taxRound' THEN
        INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description)
          VALUES(posted,public.resolve_mapping_account('SALE_POS_REVENUE'),0,1,'Synthetic tax rounding');
      ELSIF scenario='loyalty' THEN
        INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description) VALUES
          (posted,public.resolve_mapping_account('SALE_DISCOUNT'),150,0,'Synthetic discount'),
          (posted,public.resolve_mapping_account('LOYALTY_LIABILITY'),0,150,'Synthetic liability');
      END IF;
      doc := public.controls_register_v1(d,r_key);
      INSERT INTO register_checks VALUES (scenario,CASE scenario
        WHEN 'journal900' THEN doc->>'status'='Confirmed discrepancy' AND doc->>'journalAmountConflict'='true'
        WHEN 'twoTenders' THEN doc->>'status'='Confirmed discrepancy' AND doc->>'tenderCountConflict'='true'
        WHEN 'taxRound' THEN doc->>'status'='Evidence matched'
        WHEN 'loyalty' THEN doc->>'status'='Evidence matched'
        WHEN 'T09' THEN doc->'rules' ? 'REV-06' AND doc->>'status'='Confirmed discrepancy'
        WHEN 'T14' THEN doc->'rules' ? 'REV-09' AND doc->>'status'='Review required'
        WHEN 'T17' THEN doc->>'day'=d::text AND public.controls_register_v1(d-1,r_key) IS NULL
        WHEN 'T18' THEN doc->>'session'=shift_id::text AND doc->>'refundSession'=alt::text AND doc->>'status'='Evidence matched'
        WHEN 'T21' THEN NOT (doc->'rules' ? 'REV-10') AND doc->>'seconds' IS NULL
        WHEN 'REV-05' THEN doc->'rules' ? 'REV-05' AND doc->>'status'='Confirmed discrepancy' END);
      CONTINUE;
    END IF;
    INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
      VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic mirror',due,other_id,owner_id,shift_id,true,
        CASE scenario WHEN 'earlyMirror' THEN stamp-interval '2 hours'
          WHEN 'earlyVoid' THEN stamp+interval '1 hour' ELSE stamp END)
      RETURNING id INTO mirror;
    IF scenario IN ('earlyVoid','earlyMirror','tabSettled') THEN
      INSERT INTO public.refund_payments(refund_id,method,amount) VALUES(mirror,'cash',due);
      INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES
        (owner_id,'order.void','orders',sale,jsonb_build_object('refund_id',mirror,
          'acting_cashier_id',other_id,'authorized_by',owner_id,'total_voided',due));
    END IF;
    IF scenario='T04' THEN
      note_id := public.control_explanation_set_v1('Q3:refund:'||mirror,'Synthetic void only',NULL);
      SELECT f INTO finding FROM jsonb_array_elements(public.controls_register_v1(d-1)->'findings') f
        WHERE f->>'key'=r_key;
      INSERT INTO register_checks VALUES ('T19 partial does not inherit mirror note',
        finding->>'event'='Partial refund' AND finding->>'explanation' IS NULL);
      SELECT f INTO finding FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
        WHERE f->>'key'=v_key;
      INSERT INTO register_checks VALUES ('T20 contradiction visible with mirror note',
        finding#>>'{explanation,id}'=note_id::text AND finding->>'status'='Confirmed discrepancy' AND finding->>'sev'='red');
    END IF;
    IF scenario='T07' THEN
      doc := public.controls_register_v1(d,'Q3:refund:'||mirror);
      INSERT INTO register_checks VALUES ('T07 orphan',doc->>'status'='Missing evidence' AND doc->'rules' ? 'REV-02');
      CONTINUE;
    END IF;
    IF scenario='T05' THEN
      INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
        VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic duplicate',due,other_id,owner_id,shift_id,true,stamp);
    END IF;
    IF scenario='T08' THEN
      SELECT id INTO STRICT source_je FROM public.journal_entries WHERE reference_type='sale_void' AND reference_id=sale;
      INSERT INTO public.journal_entries(entry_number,entry_date,description,reference_type,reference_id,status,
        total_debit,total_credit,created_by) VALUES('S-'||gen_random_uuid(),d,'Synthetic duplicate',
        'sale_refund',mirror,'posted',due,due,owner_id) RETURNING id INTO posted;
      INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description)
        SELECT posted,account_id,debit,credit,'Synthetic duplicate' FROM public.journal_entry_lines WHERE journal_entry_id=source_je;
    END IF;
    doc := public.controls_register_v1(d,v_key);
    INSERT INTO register_checks VALUES (scenario,CASE scenario
      WHEN 'earlyVoid' THEN doc->>'status'='Confirmed discrepancy' AND NOT (doc->'rules' ? 'REV-01')
        AND doc->>'voidBeforeRecognition'='true' AND doc->>'mirrorBeforeRecognition'='false'
      WHEN 'earlyMirror' THEN doc->>'status'='Confirmed discrepancy' AND NOT (doc->'rules' ? 'REV-01')
        AND doc->>'mirrorBeforeRecognition'='true' AND doc->>'voidBeforeRecognition'='false'
      WHEN 'tabSettled' THEN doc->>'voidBeforeRecognition'='false' AND doc->>'mirrorBeforeRecognition'='false'
      WHEN 'T04' THEN doc->'rules' ? 'REV-04' AND doc->>'status'='Confirmed discrepancy'
      WHEN 'T05' THEN doc->'rules' ? 'REV-03' AND doc->>'status'='Confirmed discrepancy'
      WHEN 'T08' THEN doc->'rules' ? 'REV-08' AND doc->>'status'='Confirmed discrepancy'
      WHEN 'T13' THEN doc->>'operator'=other_id::text AND doc->>'approver'=owner_id::text AND doc->>'server'='Synthetic server'
      WHEN 'T15' THEN NOT (doc->'rules' ? 'REV-10') END);
  END LOOP;
END;
$fixture$;
SELECT ok(passed IS TRUE,label) FROM register_checks ORDER BY label;
SELECT * FROM finish();
ROLLBACK;
