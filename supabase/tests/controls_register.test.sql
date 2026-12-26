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
  prior jsonb; after_read jsonb; n int; delay_s int; test_role text;
  permanent_id uuid; canonical_id uuid; partial_id uuid;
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
  UPDATE public.user_sessions SET permissions_snapshot=ARRAY['reports.financial.read'] WHERE id=other_sid;
  FOREACH test_role IN ARRAY ARRAY['ADMIN','MANAGER','CASHIER'] LOOP
    UPDATE public.user_profiles SET role_code=test_role WHERE id=other_id;
    BEGIN
      PERFORM public.controls_register_v1(d);
      RAISE EXCEPTION 'non-owner admitted';
    EXCEPTION WHEN SQLSTATE 'P0003' THEN
      INSERT INTO register_checks VALUES('T24 financial permission denied '||test_role,SQLERRM='super_admin_only');
    END;
    BEGIN
      PERFORM public.controls_register_v1(d,'Q3:void:'||gen_random_uuid());
      RAISE EXCEPTION 'non-owner admitted to detail';
    EXCEPTION WHEN SQLSTATE 'P0003' THEN
      INSERT INTO register_checks VALUES('T24 detail denied '||test_role,SQLERRM='super_admin_only');
    END;
  END LOOP;
  UPDATE public.user_profiles SET role_code='ADMIN' WHERE id=other_id;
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
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,other_id,200000,0,200000,stamp,stamp)
    RETURNING id INTO sale;
  UPDATE public.orders SET status='voided',voided_at=stamp,voided_by=owner_id,void_reason='Synthetic void' WHERE id=sale;
  INSERT INTO public.refunds(order_id,refund_number,reason,total,tax_refunded,refunded_by,authorized_by,session_id,is_full_void,created_at)
    VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic mirror',200000,0,other_id,owner_id,shift_id,true,stamp)
    RETURNING id INTO mirror;
  INSERT INTO public.refund_payments(refund_id,method,amount) VALUES(mirror,'store_credit',200000);
  v_key := 'Q3:void:'||sale;
  r_key := 'Q3:refund:'||mirror;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES
    (owner_id,'order.void','orders',sale,jsonb_build_object('refund_id',gen_random_uuid(),
     'acting_cashier_id',other_id,'authorized_by',owner_id,'total_voided',200000));
  INSERT INTO register_checks VALUES ('an unlinked audit is not evidence',
    public.controls_register_v1(d,v_key)->>'status'='Missing evidence');
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES
    (owner_id,'order.void','orders',sale,jsonb_build_object('refund_id',mirror,
     'acting_cashier_id',other_id,'authorized_by',owner_id,'total_voided',200000))
    RETURNING id INTO audit_id;

  note_id := public.control_explanation_set_v1(r_key,'Mirror day',d);
  SELECT f INTO finding FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES('T19 mirror only',finding#>>'{explanation,id}'=note_id::text);
  PERFORM public.control_explanation_set_v1(v_key,'Permanent',NULL);
  prior := jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(o)) FROM public.orders o WHERE o.id=sale),
    (SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.journal_entries j WHERE j.reference_id IN (sale,mirror)),
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.order_payments p WHERE p.order_id=sale),
    (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM public.stock_movements m WHERE m.reference_id IN (sale,mirror)));
  after_read := jsonb_build_array(public.controls_weekly_v1(d),public.controls_settlements_v1(d,d+1,true));
  doc := public.controls_register_v1(d);
  INSERT INTO register_checks VALUES('T02 repeat',doc=public.controls_register_v1(d));
  PERFORM public.controls_register_v1(d,v_key);
  INSERT INTO register_checks VALUES ('T27 weekly and settlements',after_read=jsonb_build_array(
    public.controls_weekly_v1(d),public.controls_settlements_v1(d,d+1,true)));
  INSERT INTO register_checks VALUES ('T28 stable reads', prior=jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(o)) FROM public.orders o WHERE o.id=sale),
    (SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM public.journal_entries j WHERE j.reference_id IN (sale,mirror)),
    (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.order_payments p WHERE p.order_id=sale),
    (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM public.stock_movements m WHERE m.reference_id IN (sale,mirror))));
  SELECT count(*) INTO n FROM jsonb_array_elements(doc->'findings') f WHERE f->>'key' IN (v_key,r_key);
  SELECT f INTO finding FROM jsonb_array_elements(doc->'findings') f WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES
    ('one void on WITA lower bound',n=1 AND finding->>'sev'='red' AND (finding->>'amount')::numeric=200000),
    ('T20 both notes',jsonb_array_length(finding->'notes')=2),
    ('mirror day overrides permanent',finding#>>'{explanation,id}'=note_id::text),
    ('no mirror as a second transaction',public.controls_register_v1(d,r_key) IS NULL),
    ('day upper bound excluded',public.controls_register_v1(d-1,v_key) IS NULL);
  PERFORM public.control_explanation_remove_v1(note_id);
  SELECT f INTO finding FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES ('canonical note restored',finding#>>'{explanation,note}'='Permanent');
  doc := public.controls_register_v1(d,v_key);
  INSERT INTO register_checks VALUES
    ('roles are distinct',doc->>'operator'=other_id::text AND doc->>'approver'=owner_id::text),
    ('exact audit',doc->>'audit'=audit_id::text),
    ('credit not cash',doc#>>'{tenders,0,method}'='store_credit'),
    ('one order reversal',jsonb_array_length(doc->'journals')=1 AND doc#>>'{journals,0,type}'='sale_void');

  SELECT jsonb_agg(f ORDER BY f->>'key') INTO prior FROM jsonb_array_elements(public.controls_daily_v2(d)->'findings') f
    WHERE f->>'ctl'<>'Q3';
  SELECT jsonb_agg(f ORDER BY f->>'key') INTO after_read FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
    WHERE f->>'ctl'<>'Q3';
  INSERT INTO register_checks VALUES ('other controls unchanged',prior IS NOT DISTINCT FROM after_read);

  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,other_id,200000,0,200000,stamp+interval '1 hour',stamp)
    RETURNING id INTO sale;
  FOREACH delay_s IN ARRAY ARRAY[-1,0,1799,1800] LOOP
    INSERT INTO public.refunds(order_id,refund_number,reason,total,tax_refunded,refunded_by,authorized_by,session_id,is_full_void,created_at)
      VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic partial',1000,0,other_id,owner_id,shift_id,false,
        stamp+interval '1 hour'+delay_s*interval '1 second') RETURNING id INTO mirror;
    SELECT f INTO finding FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
      WHERE f->>'key'='Q3:refund:'||mirror;
    INSERT INTO register_checks VALUES ('timing seconds '||delay_s,
      (finding->>'sev'='red')=(delay_s>=0 AND delay_s<1800)
      AND (finding->>'detail' LIKE '%precedes%')=(delay_s<0));
  END LOOP;
  SELECT count(DISTINCT f->>'key') INTO n FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
    JOIN public.refunds r ON f->>'key'='Q3:refund:'||r.id WHERE r.order_id=sale;
  INSERT INTO register_checks VALUES ('T03 distinct partial refunds',n=4);
  -- Deux circuits sans remboursement. Le total courant ne suffit pas à les identifier.
  FOREACH delay_s IN ARRAY ARRAY[0,1] LOOP
    INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
      subtotal,tax_amount,total,voided_at,voided_by,void_reason)
      VALUES('S-'||gen_random_uuid(),'take_out','voided',CASE WHEN delay_s=0 THEN 'pos' ELSE 'tablet' END,
      shift_id,other_id,0,0,0,stamp,CASE WHEN delay_s=0 THEN owner_id ELSE other_id END,'Synthetic cancel')
      RETURNING id INTO sale;
    INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata) VALUES
      (other_id,CASE WHEN delay_s=0 THEN 'order.cancel_unpaid' ELSE 'order.close_cancelled_tablet' END,
       'orders',sale,CASE WHEN delay_s=0 THEN jsonb_build_object('authorized_by',owner_id,
       'acting_cashier_id',other_id) ELSE '{}'::jsonb END) RETURNING id INTO audit_id;
    doc := public.controls_register_v1(d,CASE WHEN delay_s=0 THEN 'Q3:order.cancel_unpaid:' ELSE 'Q3:order.close_cancelled_tablet:' END||audit_id);
    INSERT INTO register_checks VALUES ('cancellation path '||delay_s,
      doc->>'event'=CASE WHEN delay_s=0 THEN 'Unpaid cancellation' ELSE 'Cancelled tablet order' END
      AND doc->>'status'='Operational cancellation' AND doc->>'operator'=other_id::text AND doc->>'refund' IS NULL AND doc->>'journals' IS NULL);
    SELECT count(*) INTO n FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
      WHERE f->>'key' IN ('Q3:void:'||sale,'Q3:order.cancel_unpaid:'||audit_id,'Q3:order.close_cancelled_tablet:'||audit_id);
    INSERT INTO register_checks VALUES ('single cancellation '||delay_s,n=1);
  END LOOP;
  -- P12-03. La date de l'audit n'ajoute pas une seconde annulation le lendemain.
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,voided_at,voided_by,void_reason,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','voided','pos',shift_id,other_id,0,0,0,
      stamp-interval '1 second',owner_id,'Synthetic midnight',stamp-interval '1 minute') RETURNING id INTO sale;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,created_at)
    VALUES(other_id,'order.cancel_unpaid','orders',sale,jsonb_build_object(
      'authorized_by',owner_id,'acting_cashier_id',other_id),stamp) RETURNING id INTO audit_id;
  r_key := 'Q3:order.cancel_unpaid:'||audit_id;
  note_id := public.control_explanation_set_v1(r_key,'Synthetic audit day',d);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-1)->'findings') f
    WHERE f->>'key'=r_key;
  INSERT INTO register_checks VALUES
    ('P12-03 historical audit note',finding#>>'{explanation,id}'=note_id::text
      AND finding#>>'{explanation,businessDay}'=d::text),
    ('P12-03 canonical detail',public.controls_register_v1(d-1,r_key)->>'event'='Unpaid cancellation'),
    ('P12-03 no duplicate detail',public.controls_register_v1(d,r_key) IS NULL),
    ('P12-03 no duplicate row',NOT EXISTS (SELECT FROM jsonb_array_elements(public.controls_register_v1(d)->'findings') f
       WHERE f->>'key' IN (r_key,'Q3:void:'||sale)));
  PERFORM public.control_explanation_set_v1(r_key,'Synthetic canonical day',d-1);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-1)->'findings') f
    WHERE f->>'key'=r_key;
  INSERT INTO register_checks VALUES ('P12-03 canonical first, both retained',
    finding#>>'{explanation,note}'='Synthetic canonical day' AND finding#>>'{notes,1,id}'=note_id::text);
  -- P12-04. Void à J 23:59:59, miroir à J+1 00:00:00. Ne pas recréer de ligne à J+1.
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,other_id,200000,0,200000,
      stamp-interval '25 hours',stamp-interval '26 hours') RETURNING id INTO sale;
  UPDATE public.orders SET status='voided',voided_at=stamp-interval '1 day 1 second',
    voided_by=owner_id,void_reason='Synthetic midnight void' WHERE id=sale;
  INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
    VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic midnight mirror',200000,other_id,owner_id,shift_id,true,
      stamp-interval '1 day') RETURNING id INTO mirror;
  v_key := 'Q3:void:'||sale;
  r_key := 'Q3:refund:'||mirror;
  note_id := public.control_explanation_set_v1(r_key,'Synthetic historical mirror day',d-1);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES
    ('P12-04 mirror day alone',finding#>>'{explanation,id}'=note_id::text
      AND finding#>>'{explanation,businessDay}'=(d-1)::text),
    ('P12-04 no second finding',NOT EXISTS (SELECT FROM jsonb_array_elements(public.controls_register_v1(d-1)->'findings') f
      WHERE f->>'key' IN (r_key,v_key))),
    ('P12-04 canonical scope only',public.controls_register_v1(d-2,v_key)->>'refund'=mirror::text
      AND public.controls_register_v1(d-2,r_key) IS NULL AND public.controls_register_v1(d-1,r_key) IS NULL
      AND public.controls_register_v1(d-1,v_key) IS NULL AND public.controls_register_v1(d-3,v_key) IS NULL);
  permanent_id := public.control_explanation_set_v1(v_key,'Synthetic permanent void',NULL);
  PERFORM public.control_explanation_set_v1(r_key,'Synthetic unrelated date',d);
  PERFORM public.control_explanation_set_v1(v_key,'Synthetic wrong key for historical date',d-1);
  PERFORM public.control_explanation_set_v1('Q3:refund:'||gen_random_uuid(),'Synthetic other refund',d-1);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES ('P12-04 historical before permanent and exact scope',
    jsonb_array_length(finding->'notes')=2 AND finding#>>'{explanation,id}'=note_id::text
    AND finding#>>'{notes,1,id}'=permanent_id::text);
  canonical_id := public.control_explanation_set_v1(r_key,'Synthetic canonical mirror day',d-2);
  INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
    VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic prior partial',1000,other_id,owner_id,shift_id,false,
      stamp-interval '1 day 2 seconds') RETURNING id INTO partial_id;
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'='Q3:refund:'||partial_id;
  INSERT INTO register_checks VALUES ('P12-04 partial remains separate',finding->>'explanation' IS NULL);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES ('P12-04 two days and permanent with contradiction',
    finding->>'status'='Confirmed discrepancy' AND finding->>'sev'='red'
    AND jsonb_array_length(finding->'notes')=3 AND finding#>>'{explanation,id}'=canonical_id::text
    AND finding#>>'{notes,1,id}'=note_id::text AND finding#>>'{notes,2,id}'=permanent_id::text);
  PERFORM public.control_explanation_remove_v1(canonical_id);
  INSERT INTO public.refunds(order_id,refund_number,reason,total,refunded_by,authorized_by,session_id,is_full_void,created_at)
    VALUES(sale,'RF-'||gen_random_uuid(),'Synthetic second mirror',200000,other_id,owner_id,shift_id,true,stamp)
    RETURNING id INTO mirror;
  PERFORM public.control_explanation_set_v1('Q3:refund:'||mirror,'Synthetic swapped date',d-1);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES ('P12-04 mirror dates cannot be swapped',
    jsonb_array_length(finding->'notes')=2 AND finding#>>'{explanation,id}'=note_id::text
    AND finding->>'status'='Confirmed discrepancy');
  PERFORM public.control_explanation_remove_v1(note_id);
  SELECT f INTO STRICT finding FROM jsonb_array_elements(public.controls_register_v1(d-2)->'findings') f
    WHERE f->>'key'=v_key;
  INSERT INTO register_checks VALUES ('P12-04 exact removals restore permanent only',
    jsonb_array_length(finding->'notes')=1 AND finding#>>'{explanation,id}'=permanent_id::text
    AND (SELECT count(*)=2 FROM public.control_explanations WHERE id IN (canonical_id,note_id) AND removed_at IS NOT NULL));
  UPDATE public.user_profiles SET is_active=false WHERE id=owner_id;
  BEGIN
    PERFORM public.controls_register_v1(d,v_key);
    RAISE EXCEPTION 'inactive profile admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO register_checks VALUES('inactive profile denied',true);
  END;
END;
$fixture$;
SELECT ok(passed IS TRUE,label) FROM register_checks ORDER BY label;
SELECT * FROM finish();
ROLLBACK;
