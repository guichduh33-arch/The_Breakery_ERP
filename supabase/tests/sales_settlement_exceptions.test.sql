-- Données synthétiques. Uniquement sur DEV, dans une transaction annulée.
BEGIN;
SET LOCAL timezone='Asia/Makassar';
SELECT no_plan();
SELECT ok(NOT has_function_privilege('anon','public.controls_settlements_v1(date,date,boolean)','EXECUTE'),
  'T15 anon denied');
SELECT ok(NOT has_function_privilege('authenticated','reporting_private.off_hours_recognitions_v1(date,date)','EXECUTE'),
  'T15 no direct access to recognition detail');

CREATE TEMP TABLE r03_checks(label text, passed boolean);
DO $fixture$
DECLARE
  owner_id uuid := gen_random_uuid(); uid uuid := gen_random_uuid(); sid uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid(); other_uid uuid := gen_random_uuid(); other_sid uuid := gen_random_uuid();
  synthetic_pin text := (100000+floor(random()*900000)::int)::text;
  claims jsonb; customer uuid; shift_id uuid; x uuid; y uuid; z uuid; missing uuid; large_order uuid; late_order uuid; off_till uuid;
  a date := current_date-3; b date := current_date-2; c date := current_date-1; d date := current_date;
  key1 uuid := gen_random_uuid(); receipt jsonb; report jsonb; row_a jsonb;
  before_payroll jsonb; late_paid uuid; prepaid uuid; void_order uuid; bad_field text; before_c numeric; before_d numeric; note_id uuid; count_before bigint;
  pair_a uuid; pair_b uuid; group_id uuid; source_name text; field_name text; other_number text; scenario text;
  original_doc jsonb; altered jsonb; items jsonb; expected_status text; batch_delta numeric;
  baseline jsonb; after_sales jsonb; j date;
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
    PERFORM public.controls_settlements_v1(a,d+1);
    RAISE EXCEPTION 'non-owner admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO r03_checks VALUES('T15 other role denied',SQLERRM='super_admin_only');
  END;
  PERFORM set_config('request.jwt.claim.sub',uid::text,true);
  PERFORM set_config('request.jwt.claims',(claims||jsonb_build_object('exp',0))::text,true);
  BEGIN
    PERFORM public.controls_settlements_v1(a,d+1,true);
    RAISE EXCEPTION 'expired session admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO r03_checks VALUES('T15 expired owner denied',SQLERRM='unauthenticated');
  END;
  PERFORM set_config('request.jwt.claims',claims::text,true);
  BEGIN
    PERFORM public.controls_settlements_v1('2025-12-21','2026-12-25',true);
    RAISE EXCEPTION 'oversized summary admitted';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    INSERT INTO r03_checks VALUES('T17 oversized comparison refused',SQLERRM='daily_sales_period_too_long');
  END;
  INSERT INTO r03_checks VALUES('T17 inclusive 367-day boundary accepted',
    public.controls_settlements_v1('2025-12-23','2026-12-25',true) ? 'deductions');
  SELECT jsonb_object_agg(day::text, public.controls_settlements_v1(day,day+1,true)->'deductions')
    INTO before_payroll FROM (VALUES(a),(b),(c),(d)) days(day);
  before_c := (public.controls_settlements_v1(c,d,true)->>'deductions')::numeric;
  before_d := (public.controls_settlements_v1(d,d+1,true)->>'deductions')::numeric;
  SELECT jsonb_object_agg(day::text,public.get_daily_sales_v5(day::text,day::text)->'summary')
    INTO baseline FROM (VALUES(a),(b),(c),(d)) days(day);
  INSERT INTO public.customers(name) VALUES('Synthetic settlement fixture') RETURNING id INTO customer;
  INSERT INTO public.pos_sessions(opened_by,opening_cash,status) VALUES(owner_id,0,'open') RETURNING id INTO shift_id;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,
      90909.09,9090.91,100000,customer,a::timestamptz,a::timestamptz) RETURNING id INTO x;
  INSERT INTO r03_checks VALUES('T02 current due before payment',
    (public.get_daily_sales_v5(a::text,a::text)#>>'{summary,outstanding_due_total}')::numeric
      -(baseline->a::text->>'outstanding_due_total')::numeric=100000);
  INSERT INTO public.order_payments(order_id,method,amount,paid_at,session_id)
    VALUES(x,'qris',30000,b::timestamptz,shift_id);
  INSERT INTO r03_checks VALUES('T02 current due before payroll',
    (public.get_daily_sales_v5(b::text,b::text)#>>'{summary,outstanding_due_total}')::numeric
      -(baseline->b::text->>'outstanding_due_total')::numeric=70000);
  receipt := public.settle_outstanding_by_payroll_v1(customer,other_id,ARRAY[x],c,'Synthetic settlement',synthetic_pin,key1);
  INSERT INTO r03_checks VALUES('T02 payroll covers only the balance',(receipt->>'total')::numeric=70000),
    ('T02 retry is idempotent',(receipt || jsonb_build_object('idempotent_replay',true))=public.settle_outstanding_by_payroll_v1(customer,other_id,ARRAY[x],c,
       'Synthetic settlement',synthetic_pin,key1)),
    ('T17 noncash on C only',(public.controls_settlements_v1(c,d,true)->>'deductions')::numeric-before_c=70000
      AND (public.controls_settlements_v1(d,d+1,true)->>'deductions')::numeric=before_d);
  FOREACH j IN ARRAY ARRAY[a,b,c,d] LOOP
    after_sales := public.get_daily_sales_v5(j::text,j::text)->'summary';
    INSERT INTO r03_checks VALUES
      ('T02 outstanding created '||j,(after_sales->>'outstanding_created_total')::numeric
        -(baseline->j::text->>'outstanding_created_total')::numeric=CASE WHEN j=a THEN 100000 ELSE 0 END),
      ('T02 collections '||j,(after_sales->>'outstanding_collections_total')::numeric
        -(baseline->j::text->>'outstanding_collections_total')::numeric=CASE WHEN j=b THEN 30000 ELSE 0 END),
      ('T02 current balance after settlement '||j,
        (after_sales->>'outstanding_due_total')::numeric=(baseline->j::text->>'outstanding_due_total')::numeric),
      ('T02 noncash '||j,(public.controls_settlements_v1(j,j+1,true)->>'deductions')::numeric
        -(before_payroll->>j::text)::numeric=CASE WHEN j=c THEN 70000 ELSE 0 END);
    INSERT INTO r03_checks VALUES('T02/T17 sales and receipts day '||j,
      (after_sales->>'total')::numeric-(baseline->j::text->>'total')::numeric=CASE WHEN j=a THEN 100000 ELSE 0 END
      AND (after_sales->>'receipts_total')::numeric-(baseline->j::text->>'receipts_total')::numeric=CASE WHEN j=b THEN 30000 ELSE 0 END);
  END LOOP;
  report := public.controls_settlements_v1(d,d+1);
  SELECT f INTO row_a FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-A:'||x;
  INSERT INTO r03_checks VALUES('T14 exact proof and technical event on D',
    row_a->>'classification'='Explained settlement' AND row_a#>>'{proof,entryDate}'=c::text
    AND (row_a#>>'{proof,statusChanged}')::timestamptz::date=d AND (row_a#>>'{proof,recorded}')::timestamptz::date=d
    AND row_a#>>'{proof,audit}' IS NOT NULL AND row_a#>>'{proof,journal}'=receipt->>'journal_entry_id'),
    ('T03 late settlement never re-recognized by Q5',NOT EXISTS(
       SELECT FROM reporting_private.off_hours_recognitions_v1(d,d+1) WHERE order_id=x));
  SELECT count(*) INTO count_before FROM public.journal_entries;
  note_id := public.control_explanation_set_v1('R03-A:'||x,'Synthetic review',d);
  INSERT INTO r03_checks VALUES('T18 day explanation is attached',EXISTS(
    SELECT FROM jsonb_array_elements(public.controls_settlements_v1(d,d+1)->'findings') f
    WHERE f#>>'{explanation,id}'=note_id::text));
  PERFORM public.control_explanation_remove_v1(note_id);
  INSERT INTO r03_checks VALUES('T18 removal preserved and no journal written',
    EXISTS(SELECT FROM public.control_explanations WHERE id=note_id AND removed_at IS NOT NULL)
    AND (SELECT count(*) FROM public.journal_entries)=count_before);

  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at)
    VALUES('S-'||gen_random_uuid(),'dine_in','draft','tablet',NULL,owner_id,90909.09,9090.91,100000,customer,a+time '12:00')
    RETURNING id INTO y;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,90909.09,9090.91,100000,customer,a+time '12:00')
    RETURNING id INTO z;
  INSERT INTO public.order_payments(order_id,method,amount,paid_at,session_id) VALUES(z,'qris',40000,b,shift_id);
  receipt := public.settle_outstanding_by_payroll_v1(customer,other_id,ARRAY[y,z],d,'Synthetic group',synthetic_pin,gen_random_uuid());
  report := public.controls_settlements_v1(d,d+1);
  INSERT INTO r03_checks VALUES('T01/T02/T04/T08 group header once, two explained allocations including draft',
    (public.controls_settlements_v1(d,d+1,true)->>'deductions')::numeric-before_d=160000
    AND (SELECT count(*) FROM jsonb_array_elements(report->'findings') f
      WHERE f->>'kind'='R03-A' AND f#>>'{proof,journal}'=receipt->>'journal_entry_id')=2
    AND NOT EXISTS(SELECT FROM public.order_payments WHERE order_id=y));
  -- Groupe indépendant : deux allocations égales, sans modifier le test de
  -- paiement partiel de 40 000 suivi d'une retenue de 60 000 ci-dessus.
  before_d := (public.controls_settlements_v1(d,d+1,true)->>'deductions')::numeric;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,
      63636.36,6363.64,70000,customer,a+time '12:00') RETURNING id INTO pair_a;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,
      63636.36,6363.64,70000,customer,a+time '12:00') RETURNING id INTO pair_b;
  receipt := public.settle_outstanding_by_payroll_v1(customer,other_id,ARRAY[pair_a,pair_b],d,
    'Synthetic equal allocations',synthetic_pin,gen_random_uuid());
  -- T04 : même montant et même cardinalité, mais une référence substituée.
  -- Les versions altérées sont annulées individuellement. L'audit valide
  -- coexiste avec chaque trace injectée, sans en masquer le défaut.
  group_id := (receipt->>'deduction_id')::uuid;
  SELECT order_number INTO other_number FROM public.orders WHERE id=x;
  FOREACH source_name IN ARRAY ARRAY['request','result','audit'] LOOP
    field_name := CASE WHEN source_name='request' THEN 'orders' ELSE 'order_numbers' END;
    SELECT CASE source_name WHEN 'request' THEN p.request WHEN 'result' THEN p.result ELSE l.metadata END
      INTO original_doc FROM public.payroll_deductions p JOIN public.audit_logs l
        ON l.entity_type='payroll_deductions' AND l.entity_id=p.id AND l.action='order.payroll_deduction'
      WHERE p.id=group_id;
    items := original_doc->field_name;
    FOREACH scenario IN ARRAY ARRAY['substitute','duplicate','reverse','missing','null','scalar','bad_element','empty',
        'note_or_number','date','wrong_actor_or_owner'] LOOP
      BEGIN
        altered := CASE scenario
          WHEN 'missing' THEN original_doc-field_name
          WHEN 'note_or_number' THEN original_doc || CASE WHEN source_name='result'
            THEN jsonb_build_object('entry_number','Synthetic mismatch') ELSE jsonb_build_object('note','Synthetic mismatch') END
          WHEN 'date' THEN original_doc||jsonb_build_object('entry_date',c)
          WHEN 'wrong_actor_or_owner' THEN original_doc||CASE source_name
            WHEN 'request' THEN jsonb_build_object('employee',owner_id)
            WHEN 'result' THEN jsonb_build_object('ok',false)
            ELSE '{}'::jsonb END
          ELSE jsonb_set(original_doc,ARRAY[field_name],CASE scenario
            WHEN 'substitute' THEN jsonb_build_array(items->0,CASE WHEN source_name='request' THEN x::text ELSE other_number END)
            WHEN 'duplicate' THEN jsonb_build_array(items->0,items->0)
            WHEN 'reverse' THEN jsonb_build_array(items->1,items->0)
            WHEN 'null' THEN 'null'::jsonb
            WHEN 'scalar' THEN items->0
            WHEN 'bad_element' THEN jsonb_build_array(items->0,123)
            WHEN 'empty' THEN '[]'::jsonb END) END;
        IF source_name='audit' THEN
          INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
            VALUES(CASE WHEN scenario='wrong_actor_or_owner' THEN other_id ELSE owner_id END,
              'order.payroll_deduction','payroll_deductions',group_id,altered,original_doc);
        ELSIF source_name='request' THEN
          UPDATE public.payroll_deductions SET request=altered WHERE id=group_id;
        ELSE
          UPDATE public.payroll_deductions SET result=altered WHERE id=group_id;
        END IF;
        report := public.controls_settlements_v1(d,d+1);
        batch_delta := (public.controls_settlements_v1(d,d+1,true)->>'deductions')::numeric-before_d;
        RAISE EXCEPTION 'rollback synthetic group variant' USING ERRCODE='P0092';
      EXCEPTION WHEN SQLSTATE 'P0092' THEN
        expected_status := CASE WHEN scenario='reverse' THEN 'Explained settlement'
          WHEN scenario IN ('missing','null','scalar','bad_element') THEN 'Missing evidence'
          ELSE 'Confirmed discrepancy' END;
        INSERT INTO r03_checks VALUES('T04 '||source_name||' '||scenario,
          batch_delta=140000 AND (SELECT count(*)=2 AND count(DISTINCT f#>>'{proof,order}')=2
            AND sum((f#>>'{proof,allocation}')::numeric)=140000
            AND bool_and((f#>>'{proof,allocation}')::numeric=70000
              AND f->>'classification'=expected_status
              AND f->>'kind'=CASE WHEN scenario='reverse' THEN 'R03-A' ELSE 'R03-D' END
              AND f#>>'{proof,journal}'=receipt->>'journal_entry_id'
              AND f#>>'{proof,deduction}'=group_id::text
              AND (f#>>'{proof,allocated}')::numeric=140000
              AND (f#>>'{proof,batch}')::numeric=140000)
            FROM jsonb_array_elements(report->'findings') f
            WHERE f#>>'{proof,order}' IN (pair_a::text,pair_b::text) AND f->>'kind'<>'R03-F'));
      END;
    END LOOP;
  END LOOP;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at) VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,owner_id,
      90909.09,9090.91,100000,now()) RETURNING id INTO missing;
  INSERT INTO r03_checks VALUES('T05/T06 nearby audit does not settle another order', EXISTS(
    SELECT FROM jsonb_array_elements(public.controls_settlements_v1(d,d+1)->'findings') f
    WHERE f->>'key'='R03-B:'||missing AND f->>'classification'='Missing evidence' AND f#>>'{proof,audit}' IS NULL));
  INSERT INTO public.order_payments(order_id,method,amount,paid_at,session_id)
    VALUES(missing,'qris',40000,now(),shift_id),(missing,'cash',80000,now(),shift_id);
  INSERT INTO r03_checks VALUES('T07 positive excess is a contradiction', EXISTS(
    SELECT FROM jsonb_array_elements(public.controls_settlements_v1(d,d+1)->'findings') f
    WHERE f->>'key'='R03-C:'||missing AND f->>'classification'='Confirmed discrepancy'));
  -- La seconde approbation doit appartenir à la même retenue.
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,
      1100000,110000,1210000,customer,a+time '08:00') RETURNING id INTO large_order;
  receipt := public.settle_outstanding_by_payroll_v1(customer,owner_id,ARRAY[large_order],c,
    'Synthetic approval',synthetic_pin,gen_random_uuid(),other_id,synthetic_pin);
  INSERT INTO r03_checks VALUES('T14 independent approval and backdated entry are explained',EXISTS(
    SELECT FROM jsonb_array_elements(public.controls_settlements_v1(d,d+1)->'findings') f
    WHERE f->>'key'='R03-A:'||large_order AND f#>>'{proof,approval}' IS NOT NULL));
  -- L'identité demandée, l'approbateur enregistré et sa trace doivent concorder.
  group_id := (receipt->>'deduction_id')::uuid;
  FOREACH scenario IN ARRAY ARRAY['approver','threshold','requested_by','missing_threshold'] LOOP
    BEGIN
      IF scenario='approver' THEN
        UPDATE public.payroll_deductions SET request=request||jsonb_build_object('approver',owner_id)
          WHERE id=group_id;
      ELSE
        INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
          SELECT actor_id,action,entity_type,entity_id,CASE scenario
            WHEN 'threshold' THEN metadata||jsonb_build_object('threshold',999999)
            WHEN 'requested_by' THEN metadata||jsonb_build_object('requested_by',other_id)
            ELSE metadata-'threshold' END,metadata
          FROM public.audit_logs WHERE action='order.payroll_deduction.second_approved' AND entity_id=group_id;
      END IF;
      report := public.controls_settlements_v1(d,d+1);
      RAISE EXCEPTION 'rollback synthetic approval' USING ERRCODE='P0093';
    EXCEPTION WHEN SQLSTATE 'P0093' THEN
      INSERT INTO r03_checks VALUES('T14 approval '||scenario,
        NOT EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-A:'||large_order)
        AND EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-D:'||large_order
          AND f->>'classification'=CASE WHEN scenario='missing_threshold' THEN 'Missing evidence' ELSE 'Confirmed discrepancy' END));
    END;
  END LOOP;
  -- Anomalie construite uniquement sur la retenue synthétique de cette transaction.
  UPDATE public.payroll_deductions SET entry_date=a-1 WHERE id=(receipt->>'deduction_id')::uuid;
  report := public.controls_settlements_v1(d,d+1);
  INSERT INTO r03_checks VALUES('R03-D journal date mismatch and R03-E entry before recognition',
    (SELECT count(*) FROM jsonb_array_elements(report->'findings') f
      WHERE f->>'key' IN ('R03-D:'||large_order,'R03-E:'||large_order)
        AND f->>'classification'='Confirmed discrepancy')=2
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-A:'||large_order));
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,owner_id,10000,1000,11000,
      c+time '23:00',c+time '23:00') RETURNING id INTO late_order;
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','backoffice',NULL,owner_id,10000,1000,11000,
      c+time '23:00',c+time '23:00') RETURNING id INTO off_till;
  report := public.controls_settlements_v1(c,d);
  INSERT INTO r03_checks VALUES('T09 off-till never counted as off-hours register sale',
    NOT EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-F:'||off_till)),
    ('R03-F actual 23:00 recognition follows the configured weekday', EXISTS(
      SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-F:'||late_order)
      = coalesce((SELECT jsonb_typeof(cfg)='null' OR '23:00'<cfg->>'open' OR '23:00'>=cfg->>'close'
        FROM (SELECT business_hours->(ARRAY['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow FROM c)::int] cfg
          FROM public.business_config WHERE id=1) config),false));
  -- Contre-exemple du reviewer. Le règlement synthétique est daté du lendemain.
  -- Aucun paiement historique ni aucune trace existante ne sont modifiés.
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,customer_id,outstanding_at,created_at)
    VALUES('S-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,owner_id,
      90909.09,9090.91,100000,customer,a::timestamptz,a::timestamptz) RETURNING id INTO late_paid;
  INSERT INTO public.order_payments(order_id,method,amount,paid_at,session_id)
    VALUES(late_paid,'qris',30000,(d+1)::timestamptz,shift_id);
  receipt := public.settle_outstanding_by_payroll_v1(customer,other_id,ARRAY[late_paid],d,
    'Synthetic late payment',synthetic_pin,gen_random_uuid());
  report := public.controls_settlements_v1(d,d+1);
  INSERT INTO r03_checks VALUES('R03-A later payment cannot justify a short allocation',
    (receipt->>'total')::numeric=70000 AND NOT EXISTS(
      SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-A:'||late_paid)
    AND EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-B:'||late_paid
      AND (f#>>'{proof,balanceAtDeduction}')::numeric=100000 AND (f#>>'{proof,beforeDeduction}')::numeric=0
      AND (f#>>'{proof,afterDeduction}')::numeric=30000));

  -- Chaque injection est annulée séparément. Une preuve valide du même acteur
  -- ne doit pas masquer une contradiction. payload ne complète jamais metadata.
  FOREACH bad_field IN ARRAY ARRAY['total','journal_entry_id','entry_date','missing'] LOOP
    BEGIN
      INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
      SELECT actor_id,action,entity_type,entity_id,CASE bad_field
        WHEN 'total' THEN metadata||jsonb_build_object('total',70001)
        WHEN 'journal_entry_id' THEN metadata||jsonb_build_object('journal_entry_id',gen_random_uuid())
        WHEN 'entry_date' THEN metadata||jsonb_build_object('entry_date',b)
        ELSE metadata-'total' END,metadata
      FROM public.audit_logs WHERE action='order.payroll_deduction'
        AND entity_id=(row_a#>>'{proof,deduction}')::uuid;
      report := public.controls_settlements_v1(d,d+1);
      RAISE EXCEPTION 'rollback synthetic trace' USING ERRCODE='P0091';
    EXCEPTION WHEN SQLSTATE 'P0091' THEN
      INSERT INTO r03_checks VALUES('R03-D audit '||bad_field,
        NOT EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-A:'||x)
        AND EXISTS(SELECT FROM jsonb_array_elements(report->'findings') f WHERE f->>'key'='R03-D:'||x
          AND f->>'classification'=CASE WHEN bad_field='missing' THEN 'Missing evidence' ELSE 'Confirmed discrepancy' END));
    END;
  END LOOP;
  -- Paiement antérieur à la livraison. Ni exception de caisse ni vente le jour B.
  SELECT jsonb_object_agg(day::text,public.get_daily_sales_v5(day::text,day::text)->'summary')
    INTO baseline FROM (VALUES(b),(c),(d)) days(day);
  INSERT INTO public.orders(order_number,order_type,status,created_via,served_by,customer_id,
    subtotal,tax_amount,total,created_at,paid_at,b2b_delivered_at)
    VALUES('S-'||gen_random_uuid(),'b2b','paid','pos',owner_id,customer,
      20000,0,20000,a,b,c+time '23:00') RETURNING id INTO prepaid;
  INSERT INTO r03_checks VALUES('T10 prepaid B2B recognized only on delivery, outside register checks',
    (public.get_daily_sales_v5(b::text,b::text)#>>'{summary,total}')::numeric
      -(baseline->b::text->>'total')::numeric=0
    AND (public.get_daily_sales_v5(c::text,c::text)#>>'{summary,total}')::numeric
      -(baseline->c::text->>'total')::numeric=20000
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(public.controls_settlements_v1(b,d)->'findings') f
      WHERE f#>>'{proof,order}'=prepaid::text));

  -- Même convention que net_revenue_full_void : le remboursement technique
  -- accompagne le void, sans nouvelle réduction du net.
  INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
    subtotal,tax_amount,total,paid_at)
    VALUES('S-'||gen_random_uuid(),'take_out','paid','pos',shift_id,owner_id,10000,1000,11000,now())
    RETURNING id INTO void_order;
  UPDATE public.orders SET status='voided',voided_at=now(),voided_by=owner_id,void_reason='Synthetic full void'
    WHERE id=void_order;
  INSERT INTO public.refunds(order_id,refund_number,reason,total,tax_refunded,refunded_by,authorized_by,session_id,is_full_void)
    VALUES(void_order,'RF-'||left(void_order::text,12),'Synthetic full void',11000,1000,owner_id,owner_id,shift_id,true);
  after_sales := public.get_daily_sales_v5(d::text,d::text)->'summary';
  INSERT INTO r03_checks VALUES('T12 full void counted once, technical refund excluded',
    (after_sales->>'net')::numeric=(baseline->d::text->>'net')::numeric
    AND (after_sales->>'refund_total')::numeric=(baseline->d::text->>'refund_total')::numeric
    AND (after_sales->>'voids_value')::numeric-(baseline->d::text->>'voids_value')::numeric=11000
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(public.controls_settlements_v1(d,d+1)->'findings') f
      WHERE f#>>'{proof,order}'=void_order::text));

  UPDATE public.user_profiles SET is_active=false WHERE id=owner_id;
  BEGIN
    PERFORM public.controls_settlements_v1(a,d+1);
    RAISE EXCEPTION 'inactive owner admitted';
  EXCEPTION WHEN SQLSTATE 'P0003' THEN
    INSERT INTO r03_checks VALUES('T15 inactive owner refused',true);
  END;
END $fixture$;
SELECT ok(passed,label) FROM r03_checks ORDER BY label;
SELECT * FROM finish();
ROLLBACK;
