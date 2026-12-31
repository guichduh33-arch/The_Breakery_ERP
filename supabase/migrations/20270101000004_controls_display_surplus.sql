-- ADR-079, décision 3 — pièces en trop au comptage du soir, pour le propriétaire.
--
-- Lecture seule, réservée au SUPER_ADMIN (page Contrôles). La caisse ne reçoit
-- rien : le comptage reste à l'aveugle (ADR-058) et ses RPC ne changent pas.
--
-- Surplus : dernière révision du comptage, base vitrine, produit alimenté par la
-- production, au moins une pièce entière. Même période que
-- `controls_exceptions_v2` : le jour choisi, ou les 7 jours qui le précèdent.
CREATE FUNCTION public.controls_display_surplus_v1(p_day date, p_week boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
 SET timezone TO 'Asia/Makassar'
AS $function$
DECLARE v_first date; v_last date; v_days int; v_rows jsonb;
BEGIN
 PERFORM public._controls_owner_v1();
 IF public.is_business_owner_v1() IS NOT TRUE OR public.request_has_active_pin_session_v1() IS NOT TRUE THEN
  RAISE EXCEPTION 'unauthenticated' USING ERRCODE='P0003'; END IF;
 IF p_day IS NULL OR p_week IS NULL OR p_day NOT BETWEEN date '1900-01-08' AND current_date THEN
  RAISE EXCEPTION 'unavailable' USING ERRCODE='P0003'; END IF;
 v_first:=p_day-CASE WHEN p_week THEN 7 ELSE 0 END;
 v_last:=p_day-CASE WHEN p_week THEN 1 ELSE 0 END;
 SELECT count(DISTINCT business_day) INTO v_days FROM public.display_day_closings
  WHERE business_day BETWEEN v_first AND v_last;
 SELECT jsonb_agg(jsonb_build_object('business_day',c.business_day,'product_id',p.id,'product_name',p.name,'unit',p.unit,
   'expected_qty',i.expected_qty,'counted_qty',i.remaining_qty,'surplus_qty',i.remaining_qty-i.expected_qty)
   ORDER BY c.business_day DESC,i.remaining_qty-i.expected_qty DESC,p.name,p.id)
 INTO v_rows
 FROM (SELECT DISTINCT ON (business_day) id,business_day FROM public.display_day_closings
        WHERE business_day BETWEEN v_first AND v_last ORDER BY business_day,revision DESC) c
 JOIN public.display_day_closing_items i ON i.closing_id=c.id
 JOIN public.products p ON p.id=i.product_id
 WHERE i.reference_basis='display' AND p.display_feed='production' AND i.remaining_qty-i.expected_qty>=1;
 RETURN jsonb_build_object('day',p_day,'week',p_week,'counted_days',v_days,'rows',COALESCE(v_rows,'[]'::jsonb));
END $function$;
REVOKE EXECUTE ON FUNCTION public.controls_display_surplus_v1(date, boolean) FROM PUBLIC, service_role;
REVOKE EXECUTE ON FUNCTION public.controls_display_surplus_v1(date, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.controls_display_surplus_v1(date, boolean) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMENT ON FUNCTION public.controls_display_surplus_v1(date, boolean) IS
  'ADR-079 : pièces comptées en trop en vitrine, propriétaire seulement (page Contrôles).';
