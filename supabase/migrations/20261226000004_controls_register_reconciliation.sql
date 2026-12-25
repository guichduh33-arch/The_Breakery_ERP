-- P1.2 — ADR-013/060/064/066/077. Conserver le contrat et les ACL de la RPC de lecture.
-- Refuser une définition inattendue au lieu de perdre une correction concurrente.
DO $patch$
DECLARE
  src text := pg_get_functiondef('public.controls_register_v1(date,text)'::regprocedure);
  edit text[];
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.controls_register_v1(date,text)'::regprocedure)
       IS DISTINCT FROM '9937774f5956c5318823c6641de8fbcd' THEN
    RAISE EXCEPTION 'Unexpected register definition';
  END IF;
  FOREACH edit SLICE 1 IN ARRAY ARRAY[
    [$old$r.total refund_total, r.is_full_void,$old$,
     $new$r.total refund_total, r.is_full_void,
      -- Même assiette que fn_create_je_for_refund et la contre-passation ADR-077.
      -- Le montant des articles avant remises ne participe pas au rapprochement.
      CASE WHEN e.is_void THEN o.total +
        CASE WHEN o.loyalty_redemption_amount>0 AND NOT public._loyalty_before_card_v1(coalesce(o.outstanding_at,o.paid_at))
             THEN o.loyalty_redemption_amount ELSE 0 END
        ELSE greatest(r.total,r.tax_refunded)+r.loyalty_redemption_restored_amount END expected_je,$new$],
    [$old$j.live_count, j.entries$old$,
     $new$j.live_count, j.amount_conflict, j.entries$new$],
    [$old$bool_and(je.status::text='posted') posted,$old$,
     $new$bool_or(je.status='posted' AND je.reference_type=CASE WHEN r.is_void THEN 'sale_void' ELSE 'sale_refund' END
          AND je.total_debit=je.total_credit AND lines.dr=je.total_debit AND lines.cr=je.total_credit
          AND je.total_debit<>r.expected_je) amount_conflict,
        bool_and(je.status::text='posted') posted,$new$],
    [$old$(financial AND operator_id=approver::text) same_actor,$old$,
     $new$-- Chaque entrée de p_tenders donne une ligne, même pour deux moyens identiques.
      (financial AND audits=1 AND jsonb_typeof(meta->'tenders_count')='number'
        AND meta->'tenders_count'<>to_jsonb(coalesce(tender_count,0))) count_conflict,
      (financial AND audits=1 AND ((NOT is_void AND NOT (meta ? 'tenders_count'))
        OR (meta ? 'tenders_count' AND jsonb_typeof(meta->'tenders_count')<>'number'))) count_gap,
      -- ADR-066 : une ardoise est reconnue avant la régularisation. Les imports et
      -- le B2B sont hors convention, leur paid_at ne prouve pas la reconnaissance.
      (is_void AND financial AND happened<coalesce(outstanding_at,paid_at)) early_void,
      (is_void AND financial AND refund_at<coalesce(outstanding_at,paid_at)) early_mirror,
      (financial AND operator_id=approver::text) same_actor,$new$],
    [$old$AND NOT mirror_conflict THEN 'REV-01'$old$,
     $new$AND NOT mirror_conflict
          AND NOT historical AND early_void IS NOT TRUE AND early_mirror IS NOT TRUE THEN 'REV-01'$new$],
    [$old$WHEN audit_gap OR audit_conflict THEN$old$,
     $new$WHEN audit_gap OR audit_conflict OR count_conflict OR count_gap THEN$new$],
    [$old$OR audit_conflict OR mirror_conflict OR unbalanced THEN$old$,
     $new$OR audit_conflict OR mirror_conflict OR unbalanced OR amount_conflict OR count_conflict
             OR early_void OR early_mirror THEN$new$],
    [$old$WHEN audit_gap OR missing_link$old$,
     $new$WHEN audit_gap OR count_gap OR missing_link$new$],
    [$old$CASE WHEN historical THEN ' · Historical$old$,
     $new$CASE WHEN NOT historical AND early_void THEN ' · Void precedes sale recognition' END,
        CASE WHEN NOT historical AND early_mirror THEN ' · Refund mirror precedes sale recognition' END,
        CASE WHEN NOT historical AND amount_conflict THEN ' · Posted reversal amount differs' END,
        CASE WHEN count_conflict THEN ' · Refund count differs from audit' END,
        CASE WHEN historical THEN ' · Historical$new$],
    [$old$'rules',codes,'auditConflict'$old$,
     $new$'rules',codes,'journalAmountConflict',amount_conflict AND NOT historical,
      'tenderCountConflict',count_conflict,'voidBeforeRecognition',early_void AND NOT historical,
      'mirrorBeforeRecognition',early_mirror AND NOT historical,'auditConflict'$new$],
    [$old$'by',author.full_name,'at',x.created_at) ORDER BY x.business_day NULLS LAST,$old$,
     $new$'businessDay',x.business_day,'by',author.full_name,'at',x.created_at)
        ORDER BY (x.business_day=p_day) DESC NULLS LAST,x.business_day NULLS LAST,$new$],
    [$old$SELECT DISTINCT ON (ce.control_key) ce.*$old$,
     $new$SELECT DISTINCT ON (ce.control_key,coalesce(ce.business_day=p_day,true)) ce.*$new$],
    [$old$AND (ce.business_day=p_day OR ce.business_day IS NULL)$old$,
     $new$AND (ce.business_day=p_day OR ce.business_day IS NULL OR
           (NOT a.financial AND ce.control_key=a.event_key AND ce.business_day=a.atime::date
             AND public.can_view_sales_day_v1(ce.business_day)))$new$],
    [$old$ORDER BY ce.control_key,ce.business_day NULLS LAST$old$,
     $new$ORDER BY ce.control_key,coalesce(ce.business_day=p_day,true),ce.business_day NULLS LAST$new$],
    [$old$OR EXISTS (SELECT FROM links l WHERE f->>'key'=ANY(l.cancel_keys))$old$,
     $new$-- La v2 rattache l'audit à created_at. Supprimer sa copie même si
      -- le void canonique est sur un autre jour WITA, sans filtrer les audits orphelins.
      OR EXISTS (SELECT FROM public.audit_logs al JOIN public.orders ord ON ord.id=al.entity_id
        WHERE al.entity_type='orders' AND al.action='order.cancel_unpaid'
          AND al.created_at>=start_at AND al.created_at<until_at AND ord.voided_at IS NOT NULL
          AND f->>'key'='Q3:order.cancel_unpaid:'||al.id)$new$]
  ] LOOP
    IF cardinality(string_to_array(src,edit[1]))<>2 THEN
      RAISE EXCEPTION 'Unexpected register expression';
    END IF;
    src := replace(src,edit[1],edit[2]);
  END LOOP;
  EXECUTE src;
END
$patch$;
