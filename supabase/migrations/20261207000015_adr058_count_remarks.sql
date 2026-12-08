-- ADR-058, lot L1b, spécification 058x section 6.6 — remarques sur les pièces
-- manquantes, et lecture du comptage (famille `get_display_day_closing`, v3).
--
-- `submit_display_count_remarks_v1` (neuve) : droit `display.count`, session
-- PIN, clé d'idempotence obligatoire. Verrouille l'en-tête du comptage
-- (révision 1 du jour métier, `FOR UPDATE`). Accepte une remarque par
-- produit dû (écart positif d'une ligne `display`), une seule fois :
-- `remark_not_due`, `remark_already_recorded`. Chaque remarque crée une
-- déclaration `display_waste` de la quantité manquante, motif et note du
-- caissier, `display_withdrawal_applied = true` (la remise au réel a déjà
-- retiré ces pièces). Un rejeu de la même clé rend le premier résultat.
-- Le manquant dû se lit sur la DERNIÈRE révision du jour (écart positif
-- expected − remaining) ; les remarques se rattachent à la révision 1. Une
-- remarque déjà donnée reste acquise ; une correction qui ramène l'écart à
-- zéro retire la remarque due (`remark_not_due` ensuite). Verrou du jour
-- métier commun avec la correction.
--
-- `get_display_day_closing_v3` (neuve) : même droit d'accès que la v2. Au
-- propriétaire, le comptage entier (référence, écart, sorties, remarques,
-- historique). À un détenteur de `display.count`, seulement la liste des
-- produits qui attendent une remarque et leurs pièces manquantes, après
-- l'envoi. `get_display_day_closing_v2` garde son contrat (caisse installée).

CREATE FUNCTION public.submit_display_count_remarks_v1(p_business_day date, p_remarks jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_request jsonb; v_items jsonb;
 v_closing public.display_day_closings%ROWTYPE; v_latest public.display_day_closings%ROWTYPE;
 v_saved record; v_line record; v_missing numeric;
 v_baseline numeric; v_decl uuid; v_n int:=0;
BEGIN
 IF v_actor IS NULL OR NOT public.request_has_active_pin_session_v1()
  OR NOT public.has_permission(auth.uid(),'display.count') THEN
  RAISE EXCEPTION 'permission_denied: display.count' USING ERRCODE='P0003'; END IF;
 IF p_idempotency_key IS NULL OR p_business_day IS NULL THEN
  RAISE EXCEPTION 'remark_identity_required' USING ERRCODE='22023'; END IF;
 IF p_remarks IS NULL OR jsonb_typeof(p_remarks)<>'array' OR jsonb_array_length(p_remarks) NOT BETWEEN 1 AND 500
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_remarks) x WHERE jsonb_typeof(x)<>'object') THEN
  RAISE EXCEPTION 'display_remarks_required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_remarks) x(product_id uuid,waste_reason text,note text)
  WHERE product_id IS NULL OR waste_reason IS NULL
   OR NOT EXISTS(SELECT 1 FROM unnest(enum_range(NULL::public.waste_reason)) r WHERE r::text=x.waste_reason)
   OR length(btrim(coalesce(note,'')))<3 OR length(note)>2000)
 OR EXISTS(SELECT product_id FROM jsonb_to_recordset(p_remarks) x(product_id uuid) GROUP BY product_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'invalid_display_remark' USING ERRCODE='22023'; END IF;
 SELECT jsonb_agg(jsonb_build_object('product_id',product_id,'waste_reason',waste_reason,'note',btrim(note)) ORDER BY product_id)
 INTO v_items FROM jsonb_to_recordset(p_remarks) x(product_id uuid,waste_reason text,note text);
 v_request:=jsonb_build_object('business_day',p_business_day,'remarks',v_items);
 PERFORM pg_advisory_xact_lock(hashtextextended('display-remark-key:'||p_idempotency_key::text,0));
 SELECT r.recorded_by,r.request,r.closing_id INTO v_saved FROM public.display_day_count_remarks r
  WHERE r.idempotency_key=p_idempotency_key LIMIT 1;
 IF FOUND THEN
  IF v_saved.recorded_by<>v_actor OR v_saved.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('closing_id',v_saved.closing_id,'business_day',p_business_day,
   'recorded',(SELECT count(*) FROM public.display_day_count_remarks WHERE idempotency_key=p_idempotency_key),
   'complete',stock_private.display_day_count_complete_v1(p_business_day),'idempotent_replay',true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day:'||p_business_day::text,0));
 SELECT * INTO v_closing FROM public.display_day_closings
  WHERE business_day=p_business_day AND revision=1 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'display_count_not_found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_latest FROM public.display_day_closings
  WHERE business_day=p_business_day ORDER BY revision DESC LIMIT 1;
 FOR v_line IN SELECT x.product_id,x.waste_reason::public.waste_reason AS waste_reason,btrim(x.note) AS note
  FROM jsonb_to_recordset(v_items) x(product_id uuid,waste_reason text,note text) ORDER BY x.product_id LOOP
  -- Le manquant dû se lit sur la dernière révision ; la remarque se rattache à la révision 1.
  v_missing:=NULL;
  SELECT i.expected_qty-i.remaining_qty INTO v_missing FROM public.display_day_closing_items i
   WHERE i.closing_id=v_latest.id AND i.product_id=v_line.product_id AND i.reference_basis='display';
  IF v_missing IS NULL OR v_missing<=0 THEN
   RAISE EXCEPTION 'remark_not_due' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM public.display_day_count_remarks WHERE closing_id=v_closing.id AND product_id=v_line.product_id) THEN
   RAISE EXCEPTION 'remark_already_recorded' USING ERRCODE='23505'; END IF;
  SELECT quantity INTO v_baseline FROM public.display_stock WHERE product_id=v_line.product_id;
  INSERT INTO public.stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
   idempotency_key,display_withdrawal_applied)
  VALUES('display_waste',v_line.product_id,v_missing,COALESCE(v_baseline,0),v_line.note,v_line.waste_reason,v_actor,
   md5('display-remark:'||v_closing.id::text||':'||v_line.product_id::text)::uuid,true) RETURNING id INTO v_decl;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
  VALUES(v_actor,'stock.declaration_submitted','stock_declarations',v_decl,
   jsonb_build_object('operation','display_waste','source','display_count_remark','closing_id',v_closing.id),
   jsonb_build_object('product_id',v_line.product_id,'quantity',v_missing,'reason',v_line.note,'waste_reason',v_line.waste_reason));
  INSERT INTO public.display_day_count_remarks(closing_id,product_id,missing_qty,waste_reason,note,declaration_id,
   recorded_by,idempotency_key,request)
  VALUES(v_closing.id,v_line.product_id,v_missing,v_line.waste_reason,v_line.note,v_decl,v_actor,p_idempotency_key,v_request);
  v_n:=v_n+1;
 END LOOP;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'display.day_count_remarks_recorded','display_day_closings',v_closing.id,
  jsonb_build_object('business_day',p_business_day),jsonb_build_object('remarks',v_items));
 RETURN jsonb_build_object('closing_id',v_closing.id,'business_day',p_business_day,'recorded',v_n,
  'complete',stock_private.display_day_count_complete_v1(p_business_day),'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.submit_display_count_remarks_v1(date, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_display_count_remarks_v1(date, jsonb, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_display_count_remarks_v1(date, jsonb, uuid) TO authenticated, service_role;

CREATE FUNCTION public.get_display_day_closing_v3(p_business_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_owner boolean:=public.is_business_owner_v1(); v_first public.display_day_closings%ROWTYPE;
 v_header public.display_day_closings%ROWTYPE; v_due jsonb; v_items jsonb; v_history jsonb;
BEGIN
 IF public.get_current_profile_id() IS NULL
  OR NOT (v_owner OR (public.request_has_active_pin_session_v1() AND public.has_permission(auth.uid(),'display.count'))) THEN
  RAISE EXCEPTION 'permission_denied: display.count' USING ERRCODE='P0003'; END IF;
 IF p_business_day IS NULL THEN RAISE EXCEPTION 'business_day_required' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_first FROM public.display_day_closings WHERE business_day=p_business_day AND revision=1;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO v_header FROM public.display_day_closings WHERE business_day=p_business_day
  ORDER BY revision DESC LIMIT 1;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('product_id',i.product_id,'product_name',p.name,'unit',p.unit,
   'missing_qty',i.expected_qty-i.remaining_qty) ORDER BY p.name,p.id),'[]'::jsonb)
 INTO v_due FROM public.display_day_closing_items i JOIN public.products p ON p.id=i.product_id
 WHERE i.closing_id=v_header.id AND i.reference_basis='display' AND i.expected_qty-i.remaining_qty>0
   AND NOT EXISTS(SELECT 1 FROM public.display_day_count_remarks r WHERE r.closing_id=v_first.id AND r.product_id=i.product_id);
 IF NOT v_owner THEN
  RETURN jsonb_build_object('closing_id',v_first.id,'business_day',p_business_day,
   'complete',stock_private.display_day_count_complete_v1(p_business_day),'is_owner',false,'remarks_due',v_due);
 END IF;
 SELECT jsonb_agg(jsonb_build_object('product_id',i.product_id,'product_name',p.name,'unit',p.unit,
   'day_end_rule',i.day_end_rule,'count_mode',i.count_mode,'reference_basis',i.reference_basis,
   'expected_qty',i.expected_qty,'remaining_qty',i.remaining_qty,'variance',i.remaining_qty-i.expected_qty,
   'transfer_qty',i.transfer_qty,'waste_qty',i.waste_qty,'waste_reason',i.waste_reason,
   'waste_reason_code',i.waste_reason_code,'waste_declaration_id',i.waste_declaration_id,'waste_status',d.status,
   'remark',(SELECT jsonb_build_object('waste_reason',r.waste_reason,'note',r.note,'missing_qty',r.missing_qty,
      'declaration_id',r.declaration_id,'declaration_status',rd.status,'recorded_by',r.recorded_by,'recorded_at',r.recorded_at)
     FROM public.display_day_count_remarks r JOIN public.stock_declarations rd ON rd.id=r.declaration_id
     WHERE r.closing_id=v_first.id AND r.product_id=i.product_id)) ORDER BY p.name,p.id)
 INTO v_items FROM public.display_day_closing_items i JOIN public.products p ON p.id=i.product_id
 LEFT JOIN public.stock_declarations d ON d.id=i.waste_declaration_id WHERE i.closing_id=v_header.id;
 SELECT jsonb_agg(jsonb_build_object('closing_id',h.id,'revision',h.revision,
  'recorded_by',h.recorded_by,'recorded_at',h.recorded_at,'correction_reason',h.correction_reason)
  ORDER BY h.revision) INTO v_history FROM public.display_day_closings h WHERE h.business_day=p_business_day;
 RETURN jsonb_build_object('closing_id',v_header.id,'business_day',p_business_day,'revision',v_header.revision,
  'recorded_by',v_header.recorded_by,'recorded_at',v_header.recorded_at,'is_owner',true,
  'complete',stock_private.display_day_count_complete_v1(p_business_day),'remarks_due',v_due,
  'items',COALESCE(v_items,'[]'::jsonb),'history',v_history);
END $function$;

REVOKE ALL ON FUNCTION public.get_display_day_closing_v3(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_display_day_closing_v3(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_display_day_closing_v3(date) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
