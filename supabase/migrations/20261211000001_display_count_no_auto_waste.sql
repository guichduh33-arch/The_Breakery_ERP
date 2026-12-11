-- ADR-068 — le comptage du soir ne déclare plus de perte automatique, sauf
-- l'expiration de la réserve Morning Delight (décision de Mamat du
-- 2026-12-11, option A). Remplace partiellement l'ADR-058.
--
-- Familles `submit_display_day_closing` (v4) et `correct_display_day_count`
-- (v4). Corps repris du corps LIVE des v3 (pg_get_functiondef, dev et prod
-- V3, md5 identiques le 2026-12-11), avec ces changements :
--   * comptage (v4) :
--       - la règle `discard` ne déclare plus le reste en perte (`leftover`) :
--         le reste compté reste en vitrine, comme `keep` ;
--       - la règle `keep` avec âge maximal ne déclare plus de perte
--         (`expired`) : l'âge maximal n'a plus d'effet au comptage ;
--       - `freeze` et `delight_reserve` sont inchangés ;
--       - l'expiration des réserves Delight ≤ jour compté est inchangée :
--         c'est la seule perte que le comptage déclare encore ;
--       - la requête enregistrée et la trace portent `version` 4.
--   * correction (v4) : sur un jour dont la révision 1 porte `version` ≥ 4,
--     un produit `discard` se corrige comme `keep` (son reste est resté en
--     vitrine). Les jours comptés avant gardent la logique v3.
-- Les v3 deviennent des relais vers les v4 : une caisse ou un back-office
-- encore sur v3 suit la nouvelle règle sans mise à jour. Le relais
-- `correct_display_day_count_v2` passe par la v3, donc par la v4.
-- Garde de dérive : les corps v3 doivent être ceux relevés le 2026-12-11.

DO $guard$
DECLARE
  v_sub text; v_cor text;
BEGIN
  v_sub := regexp_replace(replace(pg_get_functiondef(
    'public.submit_display_day_closing_v3(date,jsonb,uuid)'::regprocedure), E'\r', ''), '[ \t]+\n', E'\n', 'g');
  v_cor := regexp_replace(replace(pg_get_functiondef(
    'public.correct_display_day_count_v3(uuid,jsonb,text,uuid)'::regprocedure), E'\r', ''), '[ \t]+\n', E'\n', 'g');
  IF md5(v_sub) <> '2b5a2e8ca54176bc027ea64d253f8807' THEN
    RAISE EXCEPTION 'adr068: submit_display_day_closing_v3 live body drifted (md5 %)', md5(v_sub);
  END IF;
  IF md5(v_cor) <> '0b3c23bce1ed18086b693dce7d82748c' THEN
    RAISE EXCEPTION 'adr068: correct_display_day_count_v3 live body drifted (md5 %)', md5(v_cor);
  END IF;
END
$guard$;

CREATE FUNCTION public.submit_display_day_closing_v4(p_business_day date, p_items jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_saved public.display_day_closings%ROWTYPE;
 v_request jsonb; v_items jsonb; v_id uuid; v_line record; v_ref numeric; v_delta numeric;
 v_exit numeric; v_res record; v_rest numeric; v_expiry uuid;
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
 v_request:=jsonb_build_object('business_day',p_business_day,'items',v_items,'version',4);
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
 FOR v_line IN SELECT x.product_id,x.remaining_qty,p.display_day_end_rule AS rule,p.display_count_mode AS mode
  FROM jsonb_to_recordset(v_items) x(product_id uuid,remaining_qty numeric)
  JOIN public.products p ON p.id=x.product_id ORDER BY x.product_id LOOP
  v_exit:=0;
  INSERT INTO public.display_stock(product_id,quantity) VALUES(v_line.product_id,0) ON CONFLICT(product_id) DO NOTHING;
  SELECT quantity INTO v_ref FROM public.display_stock WHERE product_id=v_line.product_id FOR UPDATE;
  v_delta:=v_line.remaining_qty-v_ref;
  IF v_delta<>0 THEN
   INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
   VALUES(v_line.product_id,'count_adjustment',v_delta,'display day count',v_actor,'display_day_closing',v_id);
   UPDATE public.display_stock SET quantity=v_line.remaining_qty,updated_at=now() WHERE product_id=v_line.product_id;
  END IF;
  -- ADR-068 : seules `freeze` et `delight_reserve` sortent le reste de la
  -- vitrine. `keep` et `discard` le laissent en vitrine, sans perte
  -- automatique : l'équipe déclare elle-même ce qu'elle jette.
  IF v_line.remaining_qty>0 AND v_line.mode='required' AND v_line.rule IN ('freeze','delight_reserve') THEN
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
  END IF;
  INSERT INTO public.display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,waste_reason,
   waste_reason_code,reference_basis,expected_qty,waste_declaration_id,day_end_rule,count_mode,transfer_qty)
  VALUES(v_id,v_line.product_id,v_line.remaining_qty,0,NULL,NULL,'display',v_ref,NULL,v_line.rule,v_line.mode,v_exit);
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
  jsonb_build_object('business_day',p_business_day,'revision',1,'version',4),jsonb_build_object('items',v_items));
 RETURN jsonb_build_object('closing_id',v_id,'business_day',p_business_day,'revision',1,
  'items',stock_private.display_day_count_result_v1(v_id),
  'complete',stock_private.display_day_count_complete_v1(p_business_day),'idempotent_replay',false);
END $function$;

CREATE FUNCTION public.correct_display_day_count_v4(p_closing_id uuid, p_counts jsonb, p_reason text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_source public.display_day_closings%ROWTYPE;
 v_saved public.display_day_closings%ROWTYPE; v_request jsonb; v_counts jsonb; v_id uuid;
 v_line record; v_d numeric; v_reserve public.display_delight_reserve%ROWTYPE; v_rule public.display_day_end_rule;
 v_no_auto_waste boolean;
BEGIN
 IF v_actor IS NULL OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'owner_required' USING ERRCODE='P0003'; END IF;
 IF p_idempotency_key IS NULL OR p_closing_id IS NULL OR length(btrim(coalesce(p_reason,'')))<3
  OR length(coalesce(p_reason,''))>2000 THEN
  RAISE EXCEPTION 'correction_identity_and_reason_required' USING ERRCODE='22023'; END IF;
 IF p_counts IS NULL OR jsonb_typeof(p_counts)<>'array' OR jsonb_array_length(p_counts) NOT BETWEEN 1 AND 500 THEN
  RAISE EXCEPTION 'display_counts_required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_counts) x WHERE jsonb_typeof(x)<>'object'
  OR x ? 'waste_qty' OR x ? 'waste_reason' OR x ? 'waste_note' OR x ? 'waste_reason_code') THEN
  RAISE EXCEPTION 'correction_cannot_change_waste' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_counts) x(product_id uuid,remaining_qty numeric)
  WHERE product_id IS NULL OR remaining_qty IS NULL OR remaining_qty<0 OR remaining_qty>9999999.999
   OR remaining_qty::text IN('NaN','Infinity','-Infinity') OR remaining_qty<>round(remaining_qty,3))
 OR EXISTS(SELECT product_id FROM jsonb_to_recordset(p_counts) x(product_id uuid) GROUP BY product_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'invalid_display_count' USING ERRCODE='22023'; END IF;
 SELECT jsonb_agg(jsonb_build_object('product_id',product_id,'remaining_qty',remaining_qty) ORDER BY product_id)
 INTO v_counts FROM jsonb_to_recordset(p_counts) x(product_id uuid,remaining_qty numeric);
 v_request:=jsonb_build_object('corrects_id',p_closing_id,'counts',v_counts,'reason',btrim(p_reason));
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day-key:'||p_idempotency_key::text,0));
 SELECT * INTO v_saved FROM public.display_day_closings WHERE idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF v_saved.recorded_by<>v_actor OR v_saved.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('closing_id',v_saved.id,'business_day',v_saved.business_day,
   'revision',v_saved.revision,'idempotent_replay',true);
 END IF;
 SELECT * INTO v_source FROM public.display_day_closings WHERE id=p_closing_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'display_count_not_found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day:'||v_source.business_day::text,0));
 IF EXISTS(SELECT 1 FROM public.display_day_closings WHERE business_day=v_source.business_day
  AND revision>v_source.revision) THEN RAISE EXCEPTION 'display_count_changed_reload' USING ERRCODE='40001'; END IF;
 IF (SELECT count(*) FROM public.display_day_closing_items WHERE closing_id=p_closing_id)<>jsonb_array_length(v_counts)
 OR EXISTS(SELECT 1 FROM jsonb_to_recordset(v_counts) x(product_id uuid) WHERE NOT EXISTS(
  SELECT 1 FROM public.display_day_closing_items i WHERE i.closing_id=p_closing_id AND i.product_id=x.product_id)) THEN
  RAISE EXCEPTION 'correction_products_must_match' USING ERRCODE='22023'; END IF;
 -- ADR-068 : un jour compté en v4 ou plus n'a retiré aucun reste `discard`
 -- de la vitrine. Le jour compté avant garde la logique v3.
 SELECT COALESCE((c.request->>'version')::int,0)>=4 INTO v_no_auto_waste
  FROM public.display_day_closings c WHERE c.business_day=v_source.business_day AND c.revision=1;
 v_no_auto_waste:=COALESCE(v_no_auto_waste,false);
 INSERT INTO public.display_day_closings(business_day,revision,supersedes_id,recorded_by,
  correction_reason,idempotency_key,request)
 VALUES(v_source.business_day,v_source.revision+1,p_closing_id,v_actor,btrim(p_reason),p_idempotency_key,v_request)
 RETURNING id INTO v_id;
 FOR v_line IN SELECT i.*,x.remaining_qty AS new_qty
  FROM public.display_day_closing_items i JOIN jsonb_to_recordset(v_counts) x(product_id uuid,remaining_qty numeric)
  ON x.product_id=i.product_id WHERE i.closing_id=p_closing_id ORDER BY i.product_id LOOP
  v_d:=v_line.new_qty-v_line.remaining_qty;
  -- Un produit compté en `optional` n'a eu aucune sortie de règle : il se
  -- corrige comme `keep` (section 6.4 point 3). Depuis l'ADR-068, un
  -- produit `discard` compté en v4 ou plus se corrige aussi comme `keep`.
  v_rule:=CASE WHEN v_line.day_end_rule IS NOT NULL AND (v_line.count_mode IS DISTINCT FROM 'required'
    OR (v_no_auto_waste AND v_line.day_end_rule='discard'))
   THEN 'keep' ELSE v_line.day_end_rule END;
  IF v_d<>0 AND v_rule IS NOT NULL AND v_rule<>'discard' THEN
   PERFORM 1 FROM public.display_stock WHERE product_id=v_line.product_id FOR UPDATE;
   IF v_rule='delight_reserve' THEN
    SELECT * INTO v_reserve FROM public.display_delight_reserve
     WHERE business_day=v_source.business_day+1 AND product_id=v_line.product_id FOR UPDATE;
    IF v_d<0 AND (NOT FOUND OR v_reserve.quantity_in-v_reserve.quantity_sold-v_reserve.quantity_expired< -v_d) THEN
     RAISE EXCEPTION 'reserve_already_used' USING ERRCODE='P0001'; END IF;
    IF v_d>0 AND FOUND AND v_reserve.quantity_expired>0 THEN
     RAISE EXCEPTION 'reserve_already_expired' USING ERRCODE='P0001'; END IF;
    INSERT INTO public.display_delight_reserve(business_day,product_id,quantity_in,source_closing_id)
    VALUES(v_source.business_day+1,v_line.product_id,GREATEST(v_d,0),v_id)
    ON CONFLICT(business_day,product_id) DO UPDATE SET quantity_in=display_delight_reserve.quantity_in+v_d,updated_at=now();
   END IF;
   INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
   VALUES(v_line.product_id,'count_adjustment',v_d,btrim(p_reason),v_actor,'display_day_closing',v_id);
   IF v_rule IN ('freeze','delight_reserve') THEN
    INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
    VALUES(v_line.product_id,CASE WHEN v_rule='freeze' THEN 'freeze' ELSE 'reserve_transfer' END::public.display_movement_type,
     -v_d,btrim(p_reason),v_actor,'display_day_closing',v_id);
   ELSE
    UPDATE public.display_stock SET quantity=quantity+v_d,updated_at=now() WHERE product_id=v_line.product_id;
   END IF;
  END IF;
  INSERT INTO public.display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,waste_reason,waste_reason_code,
   reference_basis,expected_qty,waste_declaration_id,day_end_rule,count_mode,transfer_qty)
  VALUES(v_id,v_line.product_id,v_line.new_qty,v_line.waste_qty,v_line.waste_reason,v_line.waste_reason_code,
   v_line.reference_basis,v_line.expected_qty,v_line.waste_declaration_id,v_line.day_end_rule,v_line.count_mode,
   CASE WHEN v_rule IN ('freeze','delight_reserve') THEN v_line.transfer_qty+v_d ELSE v_line.transfer_qty END);
 END LOOP;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'display.day_count_corrected','display_day_closings',v_id,
  jsonb_build_object('business_day',v_source.business_day,'supersedes_id',p_closing_id,'reason',btrim(p_reason),'version',4),
  jsonb_build_object('counts',v_counts));
 RETURN jsonb_build_object('closing_id',v_id,'business_day',v_source.business_day,
  'revision',v_source.revision+1,'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.submit_display_day_closing_v4(date, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_display_day_closing_v4(date, jsonb, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_display_day_closing_v4(date, jsonb, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.correct_display_day_count_v4(uuid, jsonb, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.correct_display_day_count_v4(uuid, jsonb, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.correct_display_day_count_v4(uuid, jsonb, text, uuid) TO authenticated, service_role;

-- Les v3 deviennent des relais : mêmes signatures, mêmes droits (CREATE OR
-- REPLACE garde les ACL en place).
CREATE OR REPLACE FUNCTION public.submit_display_day_closing_v3(p_business_day date, p_items jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.submit_display_day_closing_v4(p_business_day, p_items, p_idempotency_key)
$function$;

CREATE OR REPLACE FUNCTION public.correct_display_day_count_v3(p_closing_id uuid, p_counts jsonb, p_reason text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.correct_display_day_count_v4(p_closing_id, p_counts, p_reason, p_idempotency_key)
$function$;

COMMENT ON FUNCTION public.submit_display_day_closing_v3(date, jsonb, uuid) IS
  'ADR-068 : relais vers submit_display_day_closing_v4, gardé pour les caisses non mises à jour.';
COMMENT ON FUNCTION public.correct_display_day_count_v3(uuid, jsonb, text, uuid) IS
  'ADR-068 : relais vers correct_display_day_count_v4, gardé pour les back-offices non mis à jour.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
