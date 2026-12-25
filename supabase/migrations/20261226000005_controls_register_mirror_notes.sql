-- ADR-060 / P12-04. Seule la recherche des notes actives change.
-- Ordre conservé : jour canonique, jour historique visible, permanente.
DO $patch$
DECLARE
  src text := pg_get_functiondef('public.controls_register_v1(date,text)'::regprocedure);
  old_scope constant text := $old$         AND (ce.business_day=p_day OR ce.business_day IS NULL OR
           (NOT a.financial AND ce.control_key=a.event_key AND ce.business_day=a.atime::date
             AND public.can_view_sales_day_v1(ce.business_day)))
         AND (ce.control_key=event_key OR (a.is_void AND ce.control_key=ANY(a.old_keys)))
$old$;
  new_scope constant text := $new$         AND (ce.control_key=a.event_key OR (a.is_void AND ce.control_key=ANY(a.old_keys)))
         AND CASE WHEN a.is_void AND ce.control_key=ANY(a.aliases) THEN
           -- La clé ET le jour historique doivent désigner le même miroir.
           EXISTS (SELECT FROM public.refunds m
             WHERE m.order_id=a.oid AND m.is_full_void AND m.id=ANY(a.ids)
               AND ce.control_key='Q3:refund:'||m.id
               AND public.can_view_sales_day_v1(m.created_at::date)
               AND public.can_view_financial_shift_v1(coalesce(m.payment_session_id,m.session_id))
               AND (ce.business_day IS NULL OR ce.business_day IN (p_day,m.created_at::date)))
         ELSE (ce.business_day=p_day OR ce.business_day IS NULL OR
           (NOT a.financial AND ce.control_key=a.event_key AND ce.business_day=a.atime::date
             AND public.can_view_sales_day_v1(ce.business_day)))
         END
$new$;
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.controls_register_v1(date,text)'::regprocedure)
       IS DISTINCT FROM 'c64f4abfb65064d3e11f2b10942d181e'
     OR cardinality(string_to_array(src,old_scope))<>2 THEN
    RAISE EXCEPTION 'Unexpected register note scope';
  END IF;
  EXECUTE replace(src,old_scope,new_scope);
END
$patch$;
