-- ADR-053/060/066/077. La reconnaissance et le paiement restent deux événements.
-- Même convention que le rapport des paiements : jour absent = inconnu,
-- jour null = fermé, ouverture incluse, fermeture exclue. Aucune heure codée en dur.
CREATE FUNCTION reporting_private.off_hours_recognitions_v1(p_from date, p_until date)
RETURNS TABLE(order_id uuid, actor uuid, amount numeric)
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT s.id, coalesce(s.waiter_id, s.served_by), s.total::numeric
  FROM reporting_private.recognized_sales_v2 s
  JOIN public.business_config b ON b.id = 1
  CROSS JOIN LATERAL (SELECT s.recognized_at AT TIME ZONE 'Asia/Makassar' AS t) z
  CROSS JOIN LATERAL (SELECT b.business_hours ->
    (ARRAY['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow FROM z.t)::int] AS hours) h
  WHERE s.recognized_at >= p_from::timestamp AT TIME ZONE 'Asia/Makassar'
    AND s.recognized_at < p_until::timestamp AT TIME ZONE 'Asia/Makassar'
    AND s.order_type <> 'b2b' AND s.session_id IS NOT NULL
    AND s.created_via NOT IN ('backoffice','import') AND NOT coalesce(s.is_historical_import,false)
    AND s.financial_import_document_id IS NULL
    AND (jsonb_typeof(hours) = 'null' OR
      (hours ?& ARRAY['open','close'] AND
        (to_char(z.t,'HH24:MI') < hours->>'open' OR to_char(z.t,'HH24:MI') >= hours->>'close')))
$$;
REVOKE ALL ON FUNCTION reporting_private.off_hours_recognitions_v1(date,date) FROM PUBLIC, anon, authenticated;

-- Correctif à contrat constant. Garde sur le corps lu en DEV, aucun autre contrôle changé.
DO $patch$
DECLARE
  src text := pg_get_functiondef('public.controls_daily_v2(date)'::regprocedure);
  before_q5 text := $old$SELECT 'Q5', 'orange', 'off_hours', coalesce(n.n, '?'), 'Sales outside opening hours (before 06:00 or after 21:00): ' || count(*) || ' orders',
     sum(o.total), 'Q5:off_hours:' || coalesce(o.served_by::text, '?')
   FROM orders o LEFT JOIN names n ON n.id = o.served_by
   WHERE o.paid_at >= v_from AND o.paid_at < v_to AND o.paid_at::time NOT BETWEEN time '06:00' AND time '21:00'
     AND o.order_type::text <> 'b2b'
   GROUP BY n.n, o.served_by$old$;
  after_q5 text := $new$SELECT 'Q5', 'orange', 'off_hours', coalesce(n.n, 'Unassigned'),
     'Sales recognized outside configured opening hours (WITA): ' || count(*) || ' orders',
     sum(o.amount), 'Q5:off_hours:' || coalesce(o.actor::text, '?')
   FROM reporting_private.off_hours_recognitions_v1(v_day,v_day+1) o
   LEFT JOIN names n ON n.id = o.actor
   GROUP BY n.n, o.actor$new$;
BEGIN
  IF md5(src) <> '039b31ddec7bc9ed91e94172a8013af3' OR cardinality(string_to_array(src,before_q5)) <> 2 THEN
    RAISE EXCEPTION 'controls_daily drift: inspect before changing Q5';
  END IF;
  EXECUTE replace(src,before_q5,after_q5);
END $patch$;

CREATE FUNCTION public.controls_settlements_v1(p_from date, p_until date, p_summary boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public SET timezone = 'Asia/Makassar' AS $$
DECLARE
  first_at timestamptz := p_from::timestamptz;
  stop_at timestamptz := p_until::timestamptz;
  result jsonb;
BEGIN
  PERFORM public._controls_owner_v1();
  IF public.is_business_owner_v1() IS NOT TRUE OR public.request_has_active_pin_session_v1() IS NOT TRUE THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE='P0003';
  END IF;
  IF p_from IS NULL OR p_until IS NULL OR p_until <= p_from THEN
    RAISE EXCEPTION 'invalid_period' USING ERRCODE='22023';
  END IF;
  -- Flux non monétaire à la date comptable, une seule fois par en-tête.
  IF p_summary THEN
    RETURN jsonb_build_object('deductions', (SELECT coalesce(sum(total),0)
      FROM public.payroll_deductions WHERE entry_date >= p_from AND entry_date < p_until));
  END IF;

  WITH off_hours AS MATERIALIZED (
    SELECT * FROM reporting_private.off_hours_recognitions_v1(p_from,p_until)
  ), candidates AS (
    SELECT s.id, s.order_number, s.total, s.recognized_at, s.outstanding_at, s.paid_at,
      s.session_id, ps.closed_at, s.customer_id, s.status, oh.order_id IS NOT NULL AS outside,
      d.id AS deduction, d.created_at AS settled, d.entry_date, d.total AS batch,
      d.created_by, d.approved_by, d.customer_id AS debtor, a.amount AS allocation, d.journal_entry_id
    FROM reporting_private.recognized_sales_v2 s
    LEFT JOIN off_hours oh ON oh.order_id=s.id
    LEFT JOIN public.pos_sessions ps ON ps.id=s.session_id
    LEFT JOIN public.payroll_deduction_orders a ON a.order_id=s.id
    LEFT JOIN public.payroll_deductions d ON d.id=a.deduction_id
    WHERE s.order_type <> 'b2b' AND s.created_via <> 'import'
      AND NOT coalesce(s.is_historical_import,false) AND s.financial_import_document_id IS NULL
      AND (oh.order_id IS NOT NULL OR
        (s.total > 0 AND s.status IN ('paid','completed') AND
          coalesce(d.created_at,s.paid_at,s.recognized_at) >= first_at AND
          coalesce(d.created_at,s.paid_at,s.recognized_at) < stop_at))
  ), evidence AS (
    SELECT c.*, p.received, p.payments, j.id AS journal, j.status AS posting,
      j.reference_id, j.reference_type, j.entry_date AS booked, j.total_credit, j.total_debit,
      lines.dr, lines.cr, lines.ids, lines.expense, lines.receivable, allocations.allocated, proof.id AS audit, approval.id AS approval
    FROM candidates c
    LEFT JOIN LATERAL (
      SELECT coalesce(sum(op.amount),0) received,
        jsonb_agg(jsonb_build_object('payment',op.id,'amount',op.amount,'paid',op.paid_at,
          'session',op.session_id,'closed',sh.closed_at) ORDER BY op.paid_at,op.id) payments
      FROM public.order_payments op LEFT JOIN public.pos_sessions sh ON sh.id=op.session_id
      WHERE op.order_id=c.id
    ) p ON true
    LEFT JOIN public.journal_entries j ON j.id=c.journal_entry_id
    LEFT JOIN LATERAL (
      SELECT sum(l.debit) dr,sum(l.credit) cr,jsonb_agg(l.id ORDER BY l.id) ids,
        sum(l.debit) FILTER (WHERE EXISTS (
          SELECT FROM public.accounting_mappings m WHERE m.mapping_key='PAYROLL_DEDUCTION_EXPENSE'
            AND m.is_active AND m.account_code=ac.code)) expense,
        sum(l.credit) FILTER (WHERE EXISTS (
          SELECT FROM public.accounting_mappings m WHERE m.mapping_key='POS_RECEIVABLE'
            AND m.is_active AND m.account_code=ac.code)) receivable
      FROM public.journal_entry_lines l LEFT JOIN public.accounts ac ON ac.id=l.account_id
      WHERE l.journal_entry_id=j.id
    ) lines ON true
    LEFT JOIN LATERAL (
      SELECT sum(x.amount) allocated FROM public.payroll_deduction_orders x WHERE x.deduction_id=c.deduction
    ) allocations ON true
    LEFT JOIN LATERAL (
      SELECT id FROM public.audit_logs WHERE entity_type='payroll_deductions' AND entity_id=c.deduction
        AND action='order.payroll_deduction' AND actor_id=c.created_by ORDER BY created_at,id LIMIT 1
    ) proof ON true
    LEFT JOIN LATERAL (
      SELECT id FROM public.audit_logs WHERE entity_type='payroll_deductions' AND entity_id=c.deduction
        AND action='order.payroll_deduction.second_approved' AND actor_id=c.approved_by
        AND actor_id<>c.created_by ORDER BY created_at,id LIMIT 1
    ) approval ON true
  ), checks AS (
    SELECT e.*,
      coalesce(settled,paid_at,recognized_at) AS event_at,
      received + coalesce(allocation,0) AS covered,
      (entry_date < recognized_at::date OR settled < recognized_at) AS early,
      (allocated <> batch OR debtor <> customer_id OR reference_id <> deduction
       OR reference_type <> 'payroll_deduction' OR booked <> entry_date
       OR (posting='posted' AND (total_credit <> batch OR total_debit <> batch OR dr <> batch OR cr <> batch))) AS mismatch,
      (journal IS NULL OR posting IS DISTINCT FROM 'posted' OR dr IS NULL OR cr IS NULL
       OR reference_id IS NULL OR reference_type IS NULL OR booked IS NULL OR total_credit IS NULL OR total_debit IS NULL
       -- Une correspondance comptable actuelle ne prouve pas le mapping historique.
       OR expense IS DISTINCT FROM batch OR receivable IS DISTINCT FROM batch
       OR audit IS NULL OR (batch>1000000 AND approval IS NULL) OR outstanding_at IS NULL OR customer_id IS NULL) AS missing
    FROM evidence e
  ), findings AS (
    SELECT c.*, r.*, CASE WHEN rule='R03-F' THEN recognized_at ELSE event_at END AS occurred
    FROM checks c CROSS JOIN LATERAL (VALUES
      ('R03-A','Explained settlement','info','The allocation settles the outstanding balance. The posted journal and audit match.',
        deduction IS NOT NULL AND covered=total AND NOT early AND NOT mismatch AND NOT missing),
      ('R03-B','Missing evidence','orange','Recorded settlements do not cover the paid order.',covered<total),
      ('R03-C','Confirmed discrepancy','red','Payments and allocations exceed the order total.',covered>total),
      ('R03-D',CASE WHEN mismatch THEN 'Confirmed discrepancy' ELSE 'Missing evidence' END,
        CASE WHEN mismatch THEN 'red' ELSE 'orange' END,
        CASE WHEN mismatch THEN 'The allocation, debtor or journal contradicts the deduction.'
          ELSE 'The posting, allocation context, audit or required independent approval is incomplete.' END,
        deduction IS NOT NULL AND (mismatch OR missing)),
      ('R03-E','Confirmed discrepancy','red','The accounting day or the recorded deduction precedes recognition.',early),
      ('R03-F','Review required','orange','Sale recognized outside configured WITA hours. Check the shift.',outside)
    ) r(rule,classification,severity,reason,applies)
    WHERE r.applies AND (rule='R03-F' OR
      (status IN ('paid','completed') AND total>0 AND event_at>=first_at AND event_at<stop_at))
  )
  SELECT coalesce(jsonb_agg(public._controls_attach_explanations_v1(jsonb_build_array(
    jsonb_build_object('ctl','R03','sev',severity,'kind',rule,'subject',order_number,
      'detail',reason,'amount',CASE WHEN rule='R03-F' THEN total ELSE coalesce(allocation,total) END,
      'key',rule||':'||id,'day',occurred::date,'classification',classification,
      'event',CASE WHEN rule='R03-F' THEN 'Recognition' WHEN deduction IS NOT NULL THEN 'Payroll deduction' ELSE 'Paid status' END,
      'alias','Order-'||left(md5(id::text),16),
      'proof',jsonb_build_object('order',id,'recognized',recognized_at,'total',total,'outstanding',outstanding_at,
        'statusChanged',paid_at,'session',session_id,'closed',closed_at,'payments',coalesce(payments,'[]'::jsonb),
        'received',received,'allocation',allocation,'deduction',deduction,'entryDate',entry_date,'recorded',settled,
        'batch',batch,'allocated',allocated,'journal',journal_entry_id,'posting',posting,'lines',ids,'debit',dr,'credit',cr,
        'audit',audit,'approval',approval))
    ),occurred::date)->0 ORDER BY occurred DESC,id,rule),'[]'::jsonb)
    INTO result FROM findings;
  RETURN jsonb_build_object('findings',result);
END $$;
REVOKE ALL ON FUNCTION public.controls_settlements_v1(date,date,boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.controls_settlements_v1(date,date,boolean) TO authenticated;
