-- ADR-066. Après 20261225000001 et 20261225000002, appliquer seulement ce
-- correctif sur les bases déjà à jour. Aucun rejeu ni changement de contrat.
CREATE OR REPLACE FUNCTION public.controls_settlements_v1(p_from date, p_until date, p_summary boolean DEFAULT false)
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
  IF p_summary AND p_until - p_from > 367 THEN
    RAISE EXCEPTION 'daily_sales_period_too_long' USING ERRCODE='22023';
  END IF;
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
      d.customer_id AS debtor, a.amount AS allocation, d.journal_entry_id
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
  ), batches AS MATERIALIZED (
    -- Une seule vérification par retenue. Toujours inclure le groupe entier,
    -- même si une commande est hors de la fenêtre commerciale du rapport.
    SELECT d.id AS deduction, links.allocated, trace.audit, trace.approval,
      trace.conflict OR (d.approved_by IS NOT NULL AND (d.approved_by=d.created_by OR d.total<=1000000))
        OR j.created_by<>d.created_by AS audit_conflict,
      trace.incomplete OR links.missing_number OR j.created_by IS NULL
        OR (d.total<=1000000 AND NOT coalesce(d.request->'approver'='null'::jsonb OR
          (d.request->>'approver') ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$',false)) AS audit_missing
    FROM (SELECT DISTINCT deduction FROM candidates WHERE deduction IS NOT NULL) ids
    JOIN public.payroll_deductions d ON d.id=ids.deduction
    LEFT JOIN public.journal_entries j ON j.id=d.journal_entry_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS n, sum(x.amount) AS allocated,
        jsonb_agg(x.order_id ORDER BY to_jsonb(x.order_id)) AS orders,
        jsonb_agg(o.order_number ORDER BY to_jsonb(o.order_number)) AS numbers,
        bool_or(nullif(btrim(o.order_number),'') IS NULL) AS missing_number
      FROM public.payroll_deduction_orders x LEFT JOIN public.orders o ON o.id=x.order_id
      WHERE x.deduction_id=d.id
    ) links
    CROSS JOIN LATERAL (
      SELECT jsonb_build_object('ok',true,'deduction_id',d.id,'journal_entry_id',d.journal_entry_id,
        'entry_number',j.entry_number,'entry_date',d.entry_date,'total',d.total,
        'orders_count',links.n,'order_numbers',links.numbers) AS receipt
    ) required
    CROSS JOIN LATERAL (
      -- L'audit renvoie la trace la plus défavorable. Une copie correcte ne
      -- neutralise jamais une autre trace contradictoire ou incomplète.
      SELECT bool_or(conflict) AS conflict, bool_or(incomplete) AS incomplete,
        (array_agg(id ORDER BY conflict DESC, incomplete DESC,id) FILTER (WHERE src='audit'))[1] AS audit,
        (array_agg(id ORDER BY conflict DESC, incomplete DESC,id) FILTER (WHERE src='approval'))[1] AS approval
      FROM (
        SELECT doc.src,doc.id,bool_or(verdict=2) AS conflict,bool_or(verdict=1) AS incomplete
        FROM (
          -- ADR-066 : metadata uniquement. Le texte de la note et les identités
          -- sont comparés côté serveur et ne sortent pas dans la preuve.
          SELECT 'audit' AS src,a.id,a.metadata AS actual,
            required.receipt || jsonb_build_object('customer_id',d.customer_id,'employee_id',d.employee_id,
              'idempotency_key',d.idempotency_key,'note',d.note,'second_approver_id',d.approved_by) AS expected,
            a.actor_id AS actor,d.created_by AS expected_actor
          FROM public.audit_logs a WHERE a.entity_type='payroll_deductions' AND a.entity_id=d.id
            AND a.action='order.payroll_deduction'
          UNION ALL
          SELECT 'approval',a.id,a.metadata,
            jsonb_build_object('requested_by',d.created_by,'total',d.total,'threshold',1000000),
            a.actor_id,d.approved_by
          FROM public.audit_logs a WHERE a.entity_type='payroll_deductions' AND a.entity_id=d.id
            AND a.action='order.payroll_deduction.second_approved'
          UNION ALL
          SELECT 'result',NULL,d.result,required.receipt,d.created_by,d.created_by
          UNION ALL
          -- Sous le seuil, ADR-066 conserve l'approbateur demandé mais l'ignore.
          SELECT 'request',NULL,d.request,jsonb_build_object('customer',d.customer_id,
            'employee',d.employee_id,'orders',links.orders,'entry_date',d.entry_date,'note',d.note)
            || CASE WHEN d.total>1000000 THEN jsonb_build_object('approver',d.approved_by)
                    ELSE '{}'::jsonb END,d.created_by,d.created_by
        ) doc
        CROSS JOIN LATERAL jsonb_each(doc.expected) e
        CROSS JOIN LATERAL (SELECT doc.actual->e.key AS val) v
        CROSS JOIN LATERAL (
          -- Tri sans DISTINCT : les permutations sont admises, les doublons
          -- restent visibles. Aucun cast de données JSON non vérifiées.
          SELECT jsonb_agg(element ORDER BY element) AS sorted,
            bool_or(jsonb_typeof(element)<>'string' OR btrim(element#>>'{}')=''
              OR (e.key='orders' AND (element#>>'{}') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) AS malformed
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v.val)='array' THEN v.val ELSE '[]'::jsonb END) el(element)
        ) arr
        CROSS JOIN LATERAL (
          SELECT CASE
            WHEN doc.actor IS NOT NULL AND doc.actor IS DISTINCT FROM doc.expected_actor THEN 2
            WHEN doc.actor IS NULL OR v.val IS NULL THEN 1
            WHEN e.key='second_approver_id' AND d.approved_by IS NULL THEN
              CASE WHEN v.val='null'::jsonb THEN 0 ELSE 2 END
            WHEN e.value='null'::jsonb OR jsonb_typeof(v.val)<>jsonb_typeof(e.value) THEN 1
            WHEN e.key IN ('orders','order_numbers') THEN CASE
              WHEN arr.malformed OR (e.key='order_numbers' AND links.missing_number) THEN 1
              WHEN arr.sorted IS DISTINCT FROM e.value THEN 2 ELSE 0 END
            WHEN v.val<>e.value THEN 2 ELSE 0 END AS verdict
        ) check_field
        GROUP BY doc.src,doc.id
      ) checked
    ) trace
  ), evidence AS (
    SELECT c.*, p.received, p.prior, p.later, p.simultaneous, p.payments, j.id AS journal, j.status AS posting,
      j.reference_id, j.reference_type, j.entry_date AS booked, j.total_credit, j.total_debit,
      lines.dr, lines.cr, lines.ids, lines.expense, lines.receivable, b.allocated, b.audit, b.audit_conflict, b.audit_missing, b.approval
    FROM candidates c
    LEFT JOIN batches b ON b.deduction=c.deduction
    LEFT JOIN LATERAL (
      -- Un versement au même instant ne prouve pas l'antériorité.
      SELECT coalesce(sum(op.amount),0) received,
        coalesce(sum(op.amount) FILTER (WHERE op.paid_at < c.settled),0) prior,
        coalesce(sum(op.amount) FILTER (WHERE op.paid_at > c.settled),0) later,
        coalesce(sum(op.amount) FILTER (WHERE op.paid_at = c.settled),0) simultaneous,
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
  ), checks AS (
    SELECT e.*,
      coalesce(settled,paid_at,recognized_at) AS event_at,
      CASE WHEN deduction IS NULL THEN received ELSE prior + allocation END AS covered,
      coalesce(audit_conflict,false) AS conflicting_trace,
      (entry_date < recognized_at::date OR settled < recognized_at) AS early,
      (coalesce(audit_conflict,false)
       OR allocated <> batch OR debtor <> customer_id OR reference_id <> deduction
       OR reference_type <> 'payroll_deduction' OR booked <> entry_date
       OR (posting='posted' AND (total_credit <> batch OR total_debit <> batch OR dr <> batch OR cr <> batch))) AS mismatch,
      (journal IS NULL OR posting IS DISTINCT FROM 'posted' OR dr IS NULL OR cr IS NULL
       OR reference_id IS NULL OR reference_type IS NULL OR booked IS NULL OR total_credit IS NULL OR total_debit IS NULL
       -- Une correspondance comptable actuelle ne prouve pas le mapping historique.
       OR expense IS DISTINCT FROM batch OR receivable IS DISTINCT FROM batch
       OR audit IS NULL OR audit_missing OR (batch>1000000 AND approval IS NULL) OR outstanding_at IS NULL OR customer_id IS NULL) AS missing
    FROM evidence e
  ), findings AS (
    SELECT c.*, r.*, CASE WHEN rule='R03-F' THEN recognized_at ELSE event_at END AS occurred
    FROM checks c CROSS JOIN LATERAL (VALUES
      ('R03-A','Explained settlement','info','The allocation settles the outstanding balance. The posted journal and audit match.',
        deduction IS NOT NULL AND covered=total AND received=prior AND simultaneous=0 AND later=0
        AND NOT early AND NOT mismatch AND NOT missing),
      ('R03-B','Missing evidence','orange',CASE WHEN deduction IS NULL THEN 'Recorded payments do not cover the paid order.'
          ELSE 'Payments proven before the deduction and its allocation do not cover the paid order.' END,covered<total),
      ('R03-C','Confirmed discrepancy','red','Payments and allocations exceed the order total.',
        covered>total OR received+coalesce(allocation,0)>total),
      ('R03-D',CASE WHEN mismatch THEN 'Confirmed discrepancy' ELSE 'Missing evidence' END,
        CASE WHEN mismatch THEN 'red' ELSE 'orange' END,
        CASE WHEN conflicting_trace THEN 'The request, receipt, journal or audit contradicts the deduction.'
          WHEN mismatch THEN 'The allocation, debtor or journal contradicts the deduction.'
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
        'received',received,
        'beforeDeduction',CASE WHEN deduction IS NOT NULL THEN prior END,
        'afterDeduction',CASE WHEN deduction IS NOT NULL THEN later END,
        'simultaneous',CASE WHEN deduction IS NOT NULL THEN simultaneous END,
        'balanceAtDeduction',CASE WHEN deduction IS NOT NULL THEN total-prior END,
        'auditCheck',CASE WHEN deduction IS NULL THEN NULL WHEN conflicting_trace THEN 'Contradictory'
          WHEN audit IS NULL OR audit_missing OR (batch>1000000 AND approval IS NULL)
            THEN 'Incomplete' ELSE 'Matched' END,
        'allocation',allocation,'deduction',deduction,'entryDate',entry_date,'recorded',settled,
        'batch',batch,'allocated',allocated,'journal',journal_entry_id,'posting',posting,'lines',ids,'debit',dr,'credit',cr,
        'audit',audit,'approval',approval))
    ),occurred::date)->0 ORDER BY occurred DESC,id,rule),'[]'::jsonb)
    INTO result FROM findings;
  RETURN jsonb_build_object('findings',result);
END $$;
REVOKE ALL ON FUNCTION public.controls_settlements_v1(date,date,boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.controls_settlements_v1(date,date,boolean) TO authenticated;
