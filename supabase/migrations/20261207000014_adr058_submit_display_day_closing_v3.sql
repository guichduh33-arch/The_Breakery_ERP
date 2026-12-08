-- ADR-058, lot L1b, spécification 058x sections 6.1 à 6.5 et 7 — comptage de
-- vitrine neuf (famille `submit_display_day_closing`, v3).
--
-- Mêmes droits que la v2 (`display.count`, session PIN), clé d'idempotence
-- obligatoire, un comptage par jour métier (`display_day_already_submitted`),
-- fenêtre veille / jour courant. Refus `display_count_not_active` tant que
-- l'interrupteur est éteint (section 6.2).
--
-- Ligne envoyée : `product_id`, `remaining_qty` (reste compté). Une clé de
-- perte (`waste_*`) est refusée : les pertes sortent de l'écart (6.6).
-- Le serveur exige une ligne pour chaque produit de vitrine actif `required`
-- (`display_count_incomplete`), refuse un produit `excluded`
-- (`display_count_excluded`) ; un `optional` absent n'est pas compté.
--
-- Pour chaque produit compté, dans l'ordre :
--   1. référence = solde de vitrine à l'envoi (`expected_qty`,
--      `reference_basis 'display'`) ;
--   2. remise au réel : `count_adjustment` de (reste − référence) si non nul ;
--   3. sortie de règle sur le reste, pour un produit `required` seulement (un
--      `optional` compté est remis au réel, sans sortie ni âge, section 6.4
--      point 3) : `discard` → perte `leftover` ;
--      `freeze` → mouvement `freeze` ; `delight_reserve` → `reserve_transfer`
--      vers la réserve du jour métier suivant ; `keep` `required` avec durée →
--      perte `expired` des pièces au-delà des entrées (`production_in`,
--      `stock_in`) des dernières `display_max_age_hours` heures ; sinon rien.
--      Les pertes passent par `stock_private.submit_day_waste_v2` (un seul
--      retrait, après la remise au réel), déclarant = le caissier.
-- Puis toute réserve Delight d'un jour ≤ jour compté expire : quantité
-- expirée sur la réserve, mouvement `waste` de référence `delight_reserve`
-- (sans effet sur la vitrine), déclaration `display_waste` motif `expired`
-- avec `display_withdrawal_applied = true`.
--
-- La réponse ne rend, après l'envoi, que les pièces manquantes et les pertes
-- de règle par produit (helper `stock_private.display_day_count_result_v1`,
-- aussi utilisé au rejeu).

CREATE FUNCTION stock_private.display_day_count_result_v1(p_closing_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'product_id', i.product_id,
           'product_name', p.name,
           'missing_qty', GREATEST(i.expected_qty - i.remaining_qty, 0),
           'rule_waste_qty', i.waste_qty,
           'rule_waste_reason', i.waste_reason_code,
           'remark_required', i.expected_qty - i.remaining_qty > 0,
           -- Les remarques vivent sur la révision 1 du jour, quelle que soit la
           -- révision lue.
           'remark_recorded', EXISTS (SELECT 1 FROM public.display_day_count_remarks r
                                       WHERE r.closing_id = c1.id AND r.product_id = i.product_id))
         ORDER BY p.name, p.id), '[]'::jsonb)
    FROM public.display_day_closing_items i
    JOIN public.display_day_closings c ON c.id = i.closing_id
    JOIN public.display_day_closings c1 ON c1.business_day = c.business_day AND c1.revision = 1
    JOIN public.products p ON p.id = i.product_id
   WHERE i.closing_id = p_closing_id
     AND i.reference_basis = 'display'
     AND (i.expected_qty - i.remaining_qty > 0 OR i.waste_qty > 0)
$function$;

REVOKE ALL ON FUNCTION stock_private.display_day_count_result_v1(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION stock_private.display_day_count_result_v1(uuid) TO service_role;

CREATE FUNCTION public.submit_display_day_closing_v3(p_business_day date, p_items jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_saved public.display_day_closings%ROWTYPE;
 v_request jsonb; v_items jsonb; v_id uuid; v_line record; v_ref numeric; v_delta numeric;
 v_exit numeric; v_waste numeric; v_code public.waste_reason; v_decl uuid; v_recent numeric;
 v_res record; v_rest numeric; v_expiry uuid;
BEGIN
 IF v_actor IS NULL OR NOT public.request_has_active_pin_session_v1()
  OR NOT public.has_permission(auth.uid(),'display.count') THEN
  RAISE EXCEPTION 'permission_denied: display.count' USING ERRCODE='P0003'; END IF;
 IF NOT stock_private.display_count_active_v1() THEN
  RAISE EXCEPTION 'display_count_not_active' USING ERRCODE='P0001'; END IF;
 IF p_idempotency_key IS NULL OR p_business_day IS NULL THEN
  RAISE EXCEPTION 'closing_identity_required' USING ERRCODE='22023'; END IF;
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>500 THEN
  RAISE EXCEPTION 'display_items_required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) x WHERE jsonb_typeof(x)<>'object') THEN
  RAISE EXCEPTION 'invalid_display_item' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_items) x
  WHERE x ? 'waste_qty' OR x ? 'waste_reason' OR x ? 'waste_note') THEN
  RAISE EXCEPTION 'waste_not_counted_here' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_items) x(product_id uuid,remaining_qty numeric)
  WHERE product_id IS NULL OR remaining_qty IS NULL OR remaining_qty::text IN('NaN','Infinity','-Infinity')
   OR remaining_qty<0 OR remaining_qty>9999999.999 OR remaining_qty<>round(remaining_qty,3))
 OR EXISTS(SELECT product_id FROM jsonb_to_recordset(p_items) x(product_id uuid) GROUP BY product_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'invalid_display_count' USING ERRCODE='22023'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('product_id',product_id,'remaining_qty',remaining_qty) ORDER BY product_id),'[]'::jsonb)
 INTO v_items FROM jsonb_to_recordset(p_items) x(product_id uuid,remaining_qty numeric);
 v_request:=jsonb_build_object('business_day',p_business_day,'items',v_items,'version',3);
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day-key:'||p_idempotency_key::text,0));
 SELECT * INTO v_saved FROM public.display_day_closings WHERE idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF v_saved.recorded_by<>v_actor OR v_saved.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('closing_id',v_saved.id,'business_day',v_saved.business_day,'revision',v_saved.revision,
   'items',stock_private.display_day_count_result_v1(v_saved.id),
   'complete',stock_private.display_day_count_complete_v1(v_saved.business_day),'idempotent_replay',true);
 END IF;
 IF p_business_day NOT BETWEEN current_date-1 AND current_date THEN
  RAISE EXCEPTION 'invalid_business_day' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day:'||p_business_day::text,0));
 IF EXISTS(SELECT 1 FROM public.display_day_closings WHERE business_day=p_business_day) THEN
  RAISE EXCEPTION 'display_day_already_submitted' USING ERRCODE='23505'; END IF;
 PERFORM p.id FROM public.products p JOIN jsonb_to_recordset(v_items) x(product_id uuid) ON x.product_id=p.id
  WHERE p.is_display_item AND p.deleted_at IS NULL ORDER BY p.id FOR UPDATE OF p;
 IF (SELECT count(*) FROM public.products p JOIN jsonb_to_recordset(v_items) x(product_id uuid) ON x.product_id=p.id
  WHERE p.is_display_item AND p.deleted_at IS NULL)<>jsonb_array_length(v_items) THEN
  RAISE EXCEPTION 'not_a_display_item' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM public.products p JOIN jsonb_to_recordset(v_items) x(product_id uuid) ON x.product_id=p.id
  WHERE p.display_count_mode='excluded') THEN
  RAISE EXCEPTION 'display_count_excluded' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.products p WHERE p.is_display_item AND p.deleted_at IS NULL
  AND COALESCE(p.is_active,true) AND p.display_count_mode='required'
  AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(v_items) x(product_id uuid) WHERE x.product_id=p.id)) THEN
  RAISE EXCEPTION 'display_count_incomplete' USING ERRCODE='22023'; END IF;
 INSERT INTO public.display_day_closings(business_day,revision,recorded_by,idempotency_key,request)
 VALUES(p_business_day,1,v_actor,p_idempotency_key,v_request) RETURNING id INTO v_id;
 FOR v_line IN SELECT x.product_id,x.remaining_qty,p.display_day_end_rule AS rule,p.display_count_mode AS mode,
   p.display_max_age_hours AS max_age
  FROM jsonb_to_recordset(v_items) x(product_id uuid,remaining_qty numeric)
  JOIN public.products p ON p.id=x.product_id ORDER BY x.product_id LOOP
  v_exit:=0; v_waste:=0; v_code:=NULL; v_decl:=NULL;
  INSERT INTO public.display_stock(product_id,quantity) VALUES(v_line.product_id,0) ON CONFLICT(product_id) DO NOTHING;
  SELECT quantity INTO v_ref FROM public.display_stock WHERE product_id=v_line.product_id FOR UPDATE;
  v_delta:=v_line.remaining_qty-v_ref;
  IF v_delta<>0 THEN
   INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
   VALUES(v_line.product_id,'count_adjustment',v_delta,'display day count',v_actor,'display_day_closing',v_id);
   UPDATE public.display_stock SET quantity=v_line.remaining_qty,updated_at=now() WHERE product_id=v_line.product_id;
  END IF;
  IF v_line.remaining_qty>0 AND v_line.mode='required' THEN
   IF v_line.rule='discard' THEN
    v_waste:=v_line.remaining_qty; v_code:='leftover';
   ELSIF v_line.rule IN ('freeze','delight_reserve') THEN
    v_exit:=v_line.remaining_qty;
    INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
    VALUES(v_line.product_id,CASE WHEN v_line.rule='freeze' THEN 'freeze' ELSE 'reserve_transfer' END::public.display_movement_type,
     -v_exit,'display day count',v_actor,'display_day_closing',v_id);
    UPDATE public.display_stock SET quantity=quantity-v_exit,updated_at=now() WHERE product_id=v_line.product_id;
    IF v_line.rule='delight_reserve' THEN
     INSERT INTO public.display_delight_reserve(business_day,product_id,quantity_in,source_closing_id)
     VALUES(p_business_day+1,v_line.product_id,v_exit,v_id)
     ON CONFLICT(business_day,product_id) DO UPDATE SET quantity_in=display_delight_reserve.quantity_in+EXCLUDED.quantity_in,
      source_closing_id=EXCLUDED.source_closing_id,updated_at=now();
    END IF;
   ELSIF v_line.rule='keep' AND v_line.mode='required' AND v_line.max_age IS NOT NULL THEN
    SELECT COALESCE(sum(m.quantity),0) INTO v_recent FROM public.display_movements m
     WHERE m.product_id=v_line.product_id AND m.movement_type IN ('production_in','stock_in') AND m.quantity>0
       AND m.created_at>=now()-make_interval(hours=>v_line.max_age);
    v_waste:=GREATEST(v_line.remaining_qty-v_recent,0); v_code:='expired';
   END IF;
  END IF;
  IF v_waste>0 THEN
   v_decl:=stock_private.submit_day_waste_v2(v_line.product_id,v_waste,v_code::text,
    md5('display-count:'||p_idempotency_key::text||':'||v_line.product_id::text)::uuid,v_code);
  END IF;
  INSERT INTO public.display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,waste_reason,
   waste_reason_code,reference_basis,expected_qty,waste_declaration_id,day_end_rule,count_mode,transfer_qty)
  VALUES(v_id,v_line.product_id,v_line.remaining_qty,v_waste,CASE WHEN v_waste>0 THEN v_code::text END,
   CASE WHEN v_waste>0 THEN v_code END,'display',v_ref,v_decl,v_line.rule,v_line.mode,v_exit);
 END LOOP;
 FOR v_res IN SELECT * FROM public.display_delight_reserve
  WHERE business_day<=p_business_day AND quantity_in-quantity_sold-quantity_expired>0
  ORDER BY business_day,product_id FOR UPDATE LOOP
  v_rest:=v_res.quantity_in-v_res.quantity_sold-v_res.quantity_expired;
  UPDATE public.display_delight_reserve SET quantity_expired=quantity_expired+v_rest,updated_at=now() WHERE id=v_res.id;
  INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
  VALUES(v_res.product_id,'waste',-v_rest,'delight reserve expired',v_actor,'delight_reserve',v_res.id);
  INSERT INTO public.stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
   idempotency_key,display_withdrawal_applied)
  VALUES('display_waste',v_res.product_id,v_rest,v_rest,'expired','expired',v_actor,
   md5('display-reserve-expiry:'||v_res.id::text||':'||v_id::text)::uuid,true) RETURNING id INTO v_expiry;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
  VALUES(v_actor,'stock.declaration_submitted','stock_declarations',v_expiry,
   jsonb_build_object('operation','display_waste','source','delight_reserve_expiry','reserve_id',v_res.id,
    'reserve_day',v_res.business_day,'closing_id',v_id),
   jsonb_build_object('product_id',v_res.product_id,'quantity',v_rest,'reason','expired','waste_reason','expired'));
 END LOOP;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'display.day_count_submitted','display_day_closings',v_id,
  jsonb_build_object('business_day',p_business_day,'revision',1,'version',3),jsonb_build_object('items',v_items));
 RETURN jsonb_build_object('closing_id',v_id,'business_day',p_business_day,'revision',1,
  'items',stock_private.display_day_count_result_v1(v_id),
  'complete',stock_private.display_day_count_complete_v1(p_business_day),'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.submit_display_day_closing_v3(date, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_display_day_closing_v3(date, jsonb, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_display_day_closing_v3(date, jsonb, uuid) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
