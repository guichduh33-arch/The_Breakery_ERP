-- ADR-060. Current observation of the orders created through the chosen date, never a historical snapshot.
-- POS event delivery is asynchronous. A removal identifies a gesture, not a sale or a loss.
CREATE FUNCTION public.controls_exceptions_v2(p_day date,p_week boolean DEFAULT false,p_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET timezone='Asia/Makassar'
AS $$
DECLARE
  owner_id uuid:=public._controls_owner_v1();
  first_day date; last_day date; answer jsonb;
BEGIN
  IF public.is_business_owner_v1() IS NOT TRUE OR public.request_has_active_pin_session_v1() IS NOT TRUE
     OR NOT EXISTS (SELECT FROM public.user_profiles WHERE id=owner_id AND is_active AND deleted_at IS NULL
       AND role_code='SUPER_ADMIN' AND auth_user_id=auth.uid()) THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE='P0003';
  END IF;
  IF p_day IS NULL OR p_week IS NULL OR p_day NOT BETWEEN date '1900-01-08' AND current_date THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='P0003';
  END IF;
  first_day:=p_day-CASE WHEN p_week THEN 7 ELSE 0 END;
  last_day:=p_day+CASE WHEN p_week THEN 0 ELSE 1 END;
  PERFORM public.assert_business_days_visible_v2(first_day,last_day-1);
  IF EXISTS(SELECT FROM generate_series(0,last_day-first_day-1) i
    WHERE public.can_view_sales_day_v1(first_day+i) IS NOT TRUE) THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='P0003';
  END IF;

  WITH events AS MATERIALIZED (
    SELECT e.*,
      CASE WHEN jsonb_typeof(e.payload->'name')='string' AND length(btrim(e.payload->>'name')) BETWEEN 1 AND 200
        THEN btrim(e.payload->>'name') END snapshot_name,
      CASE WHEN e.payload->>'product_id' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
        THEN (e.payload->>'product_id')::uuid END snapshot_product,
      CASE WHEN e.payload ? 'extra_on_sent_item' THEN
        CASE WHEN e.order_item_id IS NULL AND e.payload->>'extra_on_sent_item' ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
          THEN (e.payload->>'extra_on_sent_item')::uuid END
        ELSE e.order_item_id END recorded_line,
      CASE WHEN NOT (e.payload ? 'extra_on_sent_item') AND e.order_item_id IS NOT NULL
          AND jsonb_typeof(e.payload->'old_qty')='number' AND jsonb_typeof(e.payload->'qty')='number'
        THEN CASE WHEN (e.payload->>'qty')::numeric<=0 AND (e.payload->>'old_qty')::numeric>0
          THEN e.payload->'old_qty' END END removed_qty,
      'POS-'||left(md5(e.device_id::text),10) terminal
    FROM public.pos_events e WHERE e.occurred_at>=first_day AND e.occurred_at<last_day
      AND e.occurred_at<=now() AND e.event_type IN ('item_added','item_removed_pre_fire')
      AND (e.session_id IS NULL OR public.can_view_financial_shift_v1(e.session_id))
  ), facts AS (
    SELECT 'open' kind,o.id source_id,o.created_at at_time,o.id ticket,o.order_number ref,
      NULL::uuid line_id,NULL::uuid actor,NULL::uuid synced,NULL::text terminal,o.session_id shift_id,
      NULL::timestamptz received,o.total amount,o.sent_to_kitchen_at kitchen,s.closed_at closed,
      NULL::timestamptz original,NULL::text prior,NULL::text revised,NULL::text audit,
      ARRAY(SELECT DISTINCT i.dispatch_station FROM public.order_items i WHERE i.order_id=o.id
        AND NOT i.is_cancelled AND i.dispatch_station IS NOT NULL ORDER BY 1) stations,
      s.id IS NULL incomplete,NULL::jsonb snapshot
    FROM public.orders o LEFT JOIN public.pos_sessions s ON s.id=o.session_id
    WHERE o.created_at<last_day AND public.can_view_sales_day_v1(o.created_at::date) AND o.created_at<=now()
      AND o.order_type='take_out' AND o.created_via IN ('pos','tablet')
      AND o.status IN ('draft','pending_payment') AND o.outstanding_at IS NULL
      AND o.paid_at IS NULL AND o.voided_at IS NULL AND NOT o.is_historical_import
      AND (o.session_id IS NULL OR public.can_view_financial_shift_v1(o.session_id))
    UNION ALL
    SELECT 'remove',e.id,e.occurred_at,e.order_id,nullif(btrim(e.order_number_snap),''),e.recorded_line,e.actor_id,e.synced_by,
      e.terminal,e.session_id,e.recorded_at,NULL,NULL,NULL,NULL,NULL,NULL,NULL,ARRAY[]::text[],
      e.actor_id IS NULL OR e.recorded_line IS NULL OR e.recorded_at IS NULL OR e.recorded_at<e.occurred_at
        OR (e.snapshot_name IS NULL AND e.snapshot_product IS NULL),
      jsonb_build_object('scope',CASE WHEN e.recorded_line IS NULL THEN 'unknown'
        WHEN e.payload ? 'extra_on_sent_item' THEN 'extra' ELSE 'line' END,
        'name',e.snapshot_name,'product',e.snapshot_product,'quantity',e.removed_qty)
    FROM events e WHERE e.event_type='item_removed_pre_fire'
    UNION ALL
    SELECT 'edit',c.id,c.created_at,o.id,o.order_number,NULL,c.corrected_by,NULL,NULL,c.session_id,
      NULL,c.amount,NULL,NULL,p.paid_at,c.old_method::text,c.new_method::text,
      CASE WHEN a.valid THEN a.audit END,ARRAY[]::text[],NOT coalesce(a.valid,false) OR p.amount<>c.amount,NULL::jsonb
    FROM public.payment_method_corrections c
    JOIN public.orders o ON o.id=c.order_id
    JOIN public.order_payments p ON p.id=c.payment_id AND p.order_id=o.id
    CROSS JOIN LATERAL (
      SELECT count(*)=1 AND bool_and(l.actor_id IS NOT DISTINCT FROM c.corrected_by
        AND l.entity_type='orders' AND l.entity_id=o.id AND l.created_at=c.created_at
        AND l.metadata @> jsonb_build_object('payment_id',p.id,'session_id',c.session_id,
          'session_closed',c.session_closed,'journal_entry_id',c.journal_entry_id)
        AND l.payload @> jsonb_build_object('amount',c.amount,'before',jsonb_build_object('method',c.old_method),
          'after',jsonb_build_object('method',c.new_method))) valid,min(l.id)::text audit
      FROM public.audit_logs l WHERE l.action='order.payment_method_corrected'
        AND l.metadata->>'correction_id'=c.id::text
    ) a
    WHERE c.created_at>=first_day AND c.created_at<last_day AND c.created_at<=now()
      AND p.paid_at::date<c.created_at::date AND public.can_view_sales_day_v1(p.paid_at::date)
      AND public.can_view_financial_shift_v1(c.session_id) AND public.can_view_financial_shift_v1(p.session_id)
      AND public.can_view_financial_shift_v1(o.session_id)
  ), keyed AS (
    SELECT f.*, 'EX-'||md5(kind||source_id::text||extract(epoch FROM at_time)::text) k FROM facts f
  ), selected AS (
    SELECT k.*,n.id note_id,n.note FROM keyed k
    LEFT JOIN public.control_explanations n ON n.control_key='EX:'||k.k
      AND n.business_day=k.at_time::date AND n.removed_at IS NULL
    WHERE p_key IS NULL OR k.k=p_key ORDER BY at_time DESC,k.k LIMIT 1001
  )
  SELECT jsonb_build_object('day',p_day,'week',p_week,'asOf',now(),
    'activity',coalesce((SELECT jsonb_object_agg(terminal,n) FROM (SELECT terminal,count(*) FILTER (WHERE event_type='item_added') n FROM events GROUP BY terminal) t),'{}'::jsonb),
    'adds',(SELECT count(*) FROM events WHERE event_type='item_added'),
    'terminals',(SELECT count(DISTINCT terminal) FROM events),
    'late',(SELECT count(*) FROM events WHERE recorded_at::date>occurred_at::date),
    'rows',coalesce(jsonb_agg(jsonb_build_object('key',k,'kind',kind,'at',at_time,'ref',ref,
      'snapshot',snapshot,'terminal',terminal,'stations',stations,'amount',amount,'closed',closed,'kitchen',kitchen,
      'status',CASE WHEN incomplete THEN 'Missing evidence' WHEN note_id IS NOT NULL THEN 'Explained'
        ELSE 'Needs review' END,
      'detail',CASE WHEN p_key IS NOT NULL THEN jsonb_build_object(
        'source',source_id,'order',ticket,'line',line_id,'shift',shift_id,'actor',actor,
        'syncedBy',synced,'received',received,'original',original,'before',prior,'after',revised,
        'audit',audit,'noteId',note_id,'note',note,
        'removedNotes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'note',h.note,'removedAt',h.removed_at)
          ORDER BY h.removed_at DESC,h.id),'[]'::jsonb)
          FROM public.control_explanations h WHERE h.control_key='EX:'||selected.k
          AND h.business_day=selected.at_time::date AND h.removed_at IS NOT NULL)) END) ORDER BY at_time DESC,k),'[]'::jsonb))
  INTO answer FROM selected;
  IF (p_key IS NOT NULL AND jsonb_array_length(answer->'rows')<>1) OR jsonb_array_length(answer->'rows')>1000 THEN
    RAISE EXCEPTION 'unavailable' USING ERRCODE='P0003';
  END IF;
  RETURN answer;
END $$;
REVOKE ALL ON FUNCTION public.controls_exceptions_v2(date,boolean,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.controls_exceptions_v2(date,boolean,text) TO authenticated;
