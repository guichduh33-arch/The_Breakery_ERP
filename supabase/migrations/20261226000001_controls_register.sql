-- ADR-013/060. Lecture seule. La v2 reste le producteur des autres contrôles.
-- La clé facultative sélectionne une seule preuve du jour, jamais un ordre arbitraire.
CREATE FUNCTION public.controls_register_v1(p_day date, p_key text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp SET timezone = 'Asia/Makassar'
AS $body$
DECLARE
  owner_id uuid := public._controls_owner_v1();
  start_at timestamptz := p_day::timestamp AT TIME ZONE 'Asia/Makassar';
  until_at timestamptz := (p_day + 1)::timestamp AT TIME ZONE 'Asia/Makassar';
  daily jsonb;
  result jsonb;
BEGIN
  IF public.is_business_owner_v1() IS NOT TRUE OR public.request_has_active_pin_session_v1() IS NOT TRUE
     OR public.can_view_sales_day_v1(p_day) IS NOT TRUE
     OR NOT EXISTS (SELECT FROM public.user_profiles WHERE id = owner_id AND is_active AND deleted_at IS NULL
                    AND role_code = 'SUPER_ADMIN' AND auth_user_id = auth.uid()) THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE='P0003';
  END IF;
  IF p_day IS NULL OR NOT isfinite(p_day) OR (p_key IS NOT NULL AND
      p_key !~ '^Q3:(void|refund|order[.]cancel_unpaid|order[.]close_cancelled_tablet):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') THEN
    RAISE EXCEPTION 'invalid_register_request' USING ERRCODE='22023';
  END IF;
  IF p_key IS NULL THEN
    daily := public.controls_daily_v2(p_day);
  END IF;

  WITH events AS (
    SELECT o.id oid, 'Q3:void:'||o.id k, o.voided_at happened, o.total amount,
           o.void_reason reason, true is_void, NULL::uuid rid
    FROM public.orders o
    WHERE public.can_view_financial_shift_v1(o.session_id) AND o.voided_at >= start_at AND o.voided_at < until_at
      AND (p_key IS NULL OR p_key='Q3:void:'||o.id OR EXISTS (
        SELECT FROM public.audit_logs z WHERE z.entity_type='orders' AND z.entity_id=o.id
        AND z.action IN ('order.cancel_unpaid','order.close_cancelled_tablet') AND p_key='Q3:'||z.action||':'||z.id))
    UNION ALL
    -- Ne jamais compter le miroir sur son jour technique si la vente a un void.
    -- Une trace isolée reste visible comme pièce incomplète.
    SELECT r.order_id, 'Q3:refund:'||r.id, r.created_at, CASE WHEN r.is_full_void THEN NULL ELSE r.total END, r.reason, false, r.id
    FROM public.refunds r JOIN public.orders o ON o.id=r.order_id
    WHERE public.can_view_financial_shift_v1(coalesce(r.payment_session_id,r.session_id)) AND r.created_at >= start_at AND r.created_at < until_at
      AND (r.is_full_void IS NOT TRUE OR o.voided_at IS NULL)
      AND (p_key IS NULL OR p_key='Q3:refund:'||r.id)
  ), links AS (
    SELECT e.*, o.order_number, o.status order_status, o.served_by, o.total order_total, o.paid_at, o.voided_by, o.order_type, o.session_id,
      o.outstanding_at, o.is_historical_import, o.financial_import_document_id,
      mirrors.n, mirrors.aliases, mirrors.ids, mirrors.partial_total, mirrors.prior_partial, r.id refund_id, r.refund_number, r.created_at refund_at,
      r.refunded_by, r.authorized_by, r.total refund_total, r.is_full_void,
      r.session_id refund_session, r.payment_session_id, r.payment_source,
      a.n audits, a.aid, a.action, a.actor_id, a.meta, a.atime, a.cancel_keys
    FROM events e JOIN public.orders o ON o.id=e.oid
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER(WHERE m.is_full_void) n,
             (array_agg(m.id ORDER BY m.id) FILTER(WHERE m.is_full_void))[1] mid,
             array_agg(m.id ORDER BY m.id) FILTER(WHERE m.is_full_void) ids,
             array_agg('Q3:refund:'||m.id) FILTER(WHERE m.is_full_void) aliases,
             sum(m.total) FILTER(WHERE NOT m.is_full_void AND m.created_at<=e.happened) partial_total,
             bool_or(NOT m.is_full_void AND m.created_at<e.happened) prior_partial
      FROM public.refunds m WHERE m.order_id=e.oid
    ) mirrors ON true
    LEFT JOIN public.refunds r ON r.id=coalesce(e.rid,CASE WHEN mirrors.n=1 THEN mirrors.mid END)
      AND r.order_id=e.oid
    LEFT JOIN LATERAL (
      SELECT count(*) n, (array_agg(al.id ORDER BY al.id))[1] aid,
        min(al.action::text) action, min(al.actor_id::text) actor_id,
        (array_agg(al.metadata ORDER BY al.id))[1] meta, min(al.created_at) atime,
        array_agg('Q3:order.cancel_unpaid:'||al.id) FILTER (WHERE al.action='order.cancel_unpaid') cancel_keys
      FROM public.audit_logs al
      WHERE al.entity_type='orders' AND al.entity_id=e.oid AND (
        (e.is_void AND al.action IN ('order.cancel_unpaid','order.close_cancelled_tablet'))
        OR (al.action=CASE WHEN e.is_void THEN 'order.void' ELSE 'order.refund' END
            AND al.metadata->>'refund_id'=r.id::text))
    ) a ON true
  ), roles AS (
    SELECT l.*,
      CASE WHEN NOT is_void AND is_full_void IS TRUE THEN 'Unresolved reversal'
           WHEN NOT is_void THEN 'Partial refund'
           WHEN n=0 AND paid_at IS NULL AND audits=1 AND action='order.cancel_unpaid' THEN 'Unpaid cancellation'
           WHEN n=0 AND paid_at IS NULL AND audits=1 AND action='order.close_cancelled_tablet' THEN 'Cancelled tablet order'
           WHEN n>=1 AND paid_at IS NOT NULL THEN 'Full void' ELSE 'Unresolved reversal' END label,
      CASE WHEN n=0 AND paid_at IS NULL AND audits=1 AND action IN ('order.cancel_unpaid','order.close_cancelled_tablet')
           THEN actor_id ELSE refunded_by::text END operator_id,
      CASE WHEN n=0 AND paid_at IS NULL AND audits=1 AND action='order.close_cancelled_tablet' THEN NULL
           WHEN is_void THEN voided_by ELSE authorized_by END approver,
      CASE WHEN NOT is_void AND is_full_void IS FALSE AND outstanding_at IS NULL
        AND NOT coalesce(is_historical_import,false) AND financial_import_document_id IS NULL THEN happened-paid_at END elapsed,
      ARRAY[k]||coalesce(aliases,ARRAY[]::text[])||coalesce(cancel_keys,ARRAY[]::text[]) old_keys
    FROM links l
  ), proof AS (
    SELECT r.*, pay.parts, pay.paid, pay.tender_count, j.live_count, j.entries, j.n journals, j.posted, j.unbalanced, j.correct_reference, j.lines_present,
      CASE WHEN audits=1 AND action IN ('order.cancel_unpaid','order.close_cancelled_tablet')
           AND r.n=0 AND is_void AND paid_at IS NULL THEN false ELSE true END financial
    FROM roles r
    LEFT JOIN LATERAL (
      SELECT sum(t.qty) tender_count, sum(t.amount) paid, jsonb_agg(jsonb_build_object('method',t.method,'amount',t.amount)
              ORDER BY t.method) FILTER (WHERE p_key IS NOT NULL) parts
      FROM (SELECT method,count(*) qty,sum(amount) amount FROM public.refund_payments
            WHERE refund_id=r.refund_id GROUP BY method) t
    ) pay ON true
    LEFT JOIN LATERAL (
      SELECT count(*) n,
        count(*) FILTER(WHERE je.status='posted' AND je.total_debit>0 AND je.total_debit=je.total_credit
          AND lines.dr=je.total_debit AND lines.cr=je.total_credit) live_count,
        bool_and(je.status::text='posted') posted,
        bool_and(je.reference_type=CASE WHEN r.is_void THEN 'sale_void' ELSE 'sale_refund' END) correct_reference,
        bool_and(lines.line_count>=2) lines_present,
        bool_or(je.status::text='posted' AND (je.total_debit<>je.total_credit
          OR (lines.line_count>=2 AND (lines.dr<>lines.cr OR lines.dr<>je.total_debit OR lines.cr<>je.total_credit)))) unbalanced,
        jsonb_agg(jsonb_build_object('id',je.id,'type',je.reference_type,'status',je.status,
          'date',je.entry_date,'at',je.created_at,'linesDebit',lines.dr,'linesCredit',lines.cr,'debit',je.total_debit,'credit',je.total_credit)
          ORDER BY je.id) FILTER (WHERE p_key IS NOT NULL) entries
      FROM public.journal_entries je
      CROSS JOIN LATERAL (SELECT count(*) line_count, sum(l.debit) dr, sum(l.credit) cr
        FROM public.journal_entry_lines l WHERE l.journal_entry_id=je.id) lines
      WHERE public.can_view_financial_entry_v2(je.id,true) AND (
        (r.is_void AND je.reference_type='sale_void' AND je.reference_id=r.oid)
        OR (je.reference_type='sale_refund' AND (je.reference_id=r.refund_id OR (r.is_void AND je.reference_id=ANY(r.ids)))))
    ) j ON true
  ), checks AS (
    SELECT p.*,
      CASE WHEN financial THEN k ELSE 'Q3:'||action||':'||aid END event_key,
      (order_type='b2b' OR coalesce(is_historical_import,false) OR financial_import_document_id IS NOT NULL) historical,
      (is_void AND n=1 AND refund_total<>amount) mirror_conflict,
      (financial AND ((is_void AND n=0) OR (NOT is_void AND is_full_void))) missing_link,
      (financial AND (journals=0 OR posted IS NOT TRUE OR lines_present IS NOT TRUE
        OR correct_reference IS NOT TRUE)) missing_je,
      (audits<>1 OR operator_id IS NULL OR
        (financial AND (approver IS NULL OR meta->>'acting_cashier_id' IS NULL
          OR meta->>'authorized_by' IS NULL OR actor_id IS NULL
          OR jsonb_typeof(meta->(CASE WHEN is_void THEN 'total_voided' ELSE 'total_refunded' END)) IS DISTINCT FROM 'number'
          OR (is_void AND action<>'order.void')))
        OR (NOT financial AND action='order.cancel_unpaid' AND (approver IS NULL OR meta->>'authorized_by' IS NULL))) audit_gap,
      (audits=1 AND (
         meta->>'acting_cashier_id'<>operator_id OR meta->>'authorized_by'<>approver::text
         OR (action IN ('order.void','order.refund') AND actor_id<>approver::text)
         OR (action IN ('order.void','order.refund')
            AND jsonb_typeof(meta->(CASE WHEN is_void THEN 'total_voided' ELSE 'total_refunded' END))='number'
            AND meta->(CASE WHEN is_void THEN 'total_voided' ELSE 'total_refunded' END)<>to_jsonb(refund_total))
       )) OR (is_void AND n=1 AND authorized_by<>voided_by) audit_conflict,
      (financial AND paid IS NOT NULL AND paid<>refund_total AND audits=1 AND
        ((NOT is_void AND meta->'tenders_count'=to_jsonb(tender_count))
         OR (is_void AND tender_count=(SELECT count(*) FROM public.order_payments WHERE order_id=p.oid)))) split_conflict,
      (financial AND operator_id=approver::text) same_actor,
      (financial AND (amount>=200000 OR (elapsed>=interval '0' AND elapsed<interval '30 min'))) threshold
    FROM proof p
  ), rules AS (
    SELECT c.*,
      array_remove(ARRAY[
        CASE WHEN is_void AND n=1 AND paid_at IS NOT NULL AND NOT mirror_conflict THEN 'REV-01' END,
        CASE WHEN missing_link THEN 'REV-02' END,
        CASE WHEN is_void AND n>1 THEN 'REV-03' END,
        CASE WHEN is_void AND financial AND prior_partial AND paid_at IS NOT NULL THEN 'REV-04' END,
        CASE WHEN NOT is_void AND NOT is_full_void AND partial_total>order_total AND paid_at IS NOT NULL THEN 'REV-05' END,
        CASE WHEN split_conflict THEN 'REV-06' END,
        CASE WHEN missing_je THEN 'REV-07' END,
        CASE WHEN live_count>1 THEN 'REV-08' END,
        CASE WHEN same_actor THEN 'REV-09' END,
        CASE WHEN threshold THEN 'REV-10' END,
        CASE WHEN audit_gap OR audit_conflict THEN 'REV-11' END,
        CASE WHEN NOT financial AND NOT audit_gap AND journals=0 AND NOT EXISTS (SELECT FROM public.order_payments op WHERE op.order_id=c.oid) THEN 'REV-12' END
      ],NULL) codes
    FROM checks c WHERE p_key IS NULL OR event_key=p_key
  ), assessed AS (
    SELECT r.*,
      CASE WHEN historical THEN 'Missing evidence'
           WHEN codes && ARRAY['REV-03','REV-04','REV-05','REV-06','REV-08']
             OR audit_conflict OR mirror_conflict OR unbalanced THEN 'Confirmed discrepancy'
           WHEN audit_gap OR missing_link OR missing_je OR
             (financial AND (refund_id IS NULL OR journals<>1 OR (paid IS DISTINCT FROM refund_total AND NOT (paid IS NULL AND refund_total=0))
               OR paid_at IS NULL OR elapsed<interval '0'))
             OR (NOT financial AND (journals<>0 OR EXISTS (SELECT FROM public.order_payments op WHERE op.order_id=r.oid))) THEN 'Missing evidence'
           WHEN NOT financial THEN 'Operational cancellation'
           WHEN same_actor OR threshold THEN 'Review required'
           ELSE 'Evidence matched' END classification
    FROM rules r
  ), rendered AS (
    SELECT a.*, jsonb_build_object(
      'ctl','Q3','kind',CASE WHEN NOT financial THEN action WHEN is_void THEN 'void' ELSE 'refund' END,
      'key',event_key,'amount',CASE WHEN financial AND label<>'Unresolved reversal' THEN amount END,
      'subject',coalesce(u.full_name,'Unknown operator'),
      'sev',CASE WHEN classification='Confirmed discrepancy' THEN 'red'
                 WHEN reason ~* '^test' THEN 'info'
                 WHEN threshold OR same_actor THEN 'red' ELSE 'orange' END,
      'detail',concat(label,' · ',order_number,' · ',classification,
        CASE WHEN historical THEN ' · Historical or B2B evidence unavailable' END,
        CASE WHEN threshold AND amount>=200000 THEN ' · At least IDR 200,000' END,
        CASE WHEN same_actor THEN ' · Same operator and approver' END,
        CASE WHEN elapsed<interval '0' THEN ' · Refund timestamp precedes paid status'
             WHEN elapsed<interval '30 min' THEN ' · Within 30 min of paid status' END),
      'event',label,'status',classification,'alias','Event-'||left(md5(event_key),16),
      'discrepancy',classification='Confirmed discrepancy','registerDay',p_day,
      'explanation',note.notes->0,'notes',note.notes) finding
    FROM assessed a LEFT JOIN public.user_profiles u ON u.id::text=a.operator_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id',x.id,'note',x.note,'permanent',x.business_day IS NULL,
        'by',author.full_name,'at',x.created_at) ORDER BY x.business_day NULLS LAST,
        (x.control_key=event_key) DESC,x.created_at DESC,x.id) notes
      FROM (SELECT DISTINCT ON (ce.control_key) ce.*
        FROM public.control_explanations ce WHERE p_key IS NULL AND ce.removed_at IS NULL
         AND (ce.business_day=p_day OR ce.business_day IS NULL)
         AND (ce.control_key=event_key OR ce.control_key=ANY(old_keys))
        ORDER BY ce.control_key,ce.business_day NULLS LAST,ce.created_at DESC) x
      LEFT JOIN public.user_profiles author ON author.id=x.created_by
    ) note ON true
  ), kept AS (
    SELECT f FROM jsonb_array_elements(daily->'findings') f
    WHERE NOT (f->>'ctl'='Q3' AND (f->>'kind' IN ('void','refund')
      OR EXISTS (SELECT FROM links l WHERE f->>'key'=ANY(l.cancel_keys))))
    UNION ALL SELECT finding FROM rendered
  )
  SELECT CASE WHEN p_key IS NULL THEN jsonb_build_object('day',p_day,'findings',
    coalesce((SELECT jsonb_agg(f ORDER BY CASE f->>'sev' WHEN 'red' THEN 0 WHEN 'orange' THEN 1 ELSE 2 END,
       f->>'ctl',abs(coalesce((f->>'amount')::numeric,0)) DESC,f->>'key') FROM kept),'[]'::jsonb))
    ELSE (SELECT jsonb_build_object('key',event_key,'day',p_day,'status',classification,'event',label,
      'rules',codes,'auditConflict',audit_conflict,'mirrorConflict',mirror_conflict,'unbalanced',unbalanced,
      'refundBreakdownIncomplete',paid IS DISTINCT FROM refund_total,'historical',historical,'amount',amount,'orderStatus',order_status,'orderTotal',order_total,
      'partialTotal',partial_total,'refundTotal',refund_total,'seconds',extract(epoch FROM elapsed),
      'at',happened,'order',oid,'number',order_number,'paidAt',paid_at,'outstandingAt',outstanding_at,
      'operator',operator_id,'approver',approver,'session',session_id,'refund',refund_id,
      'refundAt',refund_at,'refundNumber',refund_number,'refundSession',refund_session,
      'paymentSession',payment_session_id,'origin',payment_source,'auditAction',CASE WHEN audits=1 THEN action END,
      'audit',CASE WHEN audits=1 THEN aid END,'auditAt',CASE WHEN audits=1 THEN atime END,
      'operatorName',(SELECT full_name FROM public.user_profiles WHERE id::text=operator_id),
      'approverName',(SELECT full_name FROM public.user_profiles WHERE id=approver),
      'server',(SELECT full_name FROM public.user_profiles WHERE id=served_by),
      'original',(SELECT jsonb_agg(jsonb_build_object('method',op.method,'amount',op.amount,'at',op.paid_at,
        'session',op.session_id) ORDER BY op.paid_at,op.id) FROM public.order_payments op
        WHERE op.order_id=rendered.oid AND public.can_view_sales_day_v1(op.paid_at::date)
        AND public.can_view_financial_shift_v1(op.session_id)),
      'shifts',(SELECT jsonb_agg(jsonb_build_object('id',ps.id,'opened',ps.opened_at,'closed',ps.closed_at)
        ORDER BY ps.id) FROM public.pos_sessions ps WHERE ps.id IN (session_id,refund_session,payment_session_id)
        AND public.can_view_financial_shift_v1(ps.id)),
      'lines',(SELECT jsonb_agg(jsonb_build_object('item',rl.order_item_id,'quantity',rl.qty,'amount',rl.amount)
        ORDER BY rl.order_item_id) FROM public.refund_lines rl JOIN public.order_items oi
          ON oi.id=rl.order_item_id AND oi.order_id=rendered.oid WHERE rl.refund_id=rendered.refund_id),
      'auditCount',audits,'mirrors',n,'tenders',parts,'journals',entries) FROM rendered)
    END INTO result;
  RETURN result;
END;
$body$;
REVOKE ALL ON FUNCTION public.controls_register_v1(date,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.controls_register_v1(date,text) TO authenticated;
