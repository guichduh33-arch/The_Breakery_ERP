-- ADR-069 — distinguer les pertes automatiques des pertes saisies par le
-- personnel (décision de Mamat du 2026-12-12, option A : étiquette seule, la
-- perte automatique reste soumise à la revue du propriétaire).
--
-- 1. Enum `stock_declaration_source` et colonne `stock_declarations.source`
--    (défaut `staff` : toutes les saisies humaines existantes restent
--    correctes sans toucher à leurs RPC).
-- 2. Reprise de l'historique sur preuve seulement :
--      - `delight_reserve_expiry` : la trace d'audit de la déclaration porte
--        `metadata.source = 'delight_reserve_expiry'` (comptages v3 et v4) ;
--      - `closing_rule` : la déclaration est liée à une ligne d'un comptage
--        v3 (`request.version = 3`), qui refusait toute perte saisie
--        (`waste_not_counted_here`) : elle vient donc d'une règle de fin de
--        journée (`discard` → leftover, âge maximal → expired).
--    Les comptages antérieurs (sans version) acceptaient des pertes saisies :
--    elles restent `staff`.
-- 3. Famille `submit_display_day_closing` (v5) : corps repris du corps LIVE
--    de la v4 (pg_get_functiondef, md5 identique en dev et en prod V3 le
--    2026-12-12). Seul changement : l'expiration de la réserve Delight écrit
--    `source = 'delight_reserve_expiry'`. La requête enregistrée garde
--    `version` 4 : la règle de comptage ne change pas, et un rejeu
--    idempotent d'un comptage envoyé par la v4 doit rester identique.
--    La v4 devient un relais vers la v5 (la caisse appelle la v4).

DO $guard$
BEGIN
  IF md5(pg_get_functiondef('public.submit_display_day_closing_v4(date,jsonb,uuid)'::regprocedure))
     <> '12831fcc70f2466c250d7e6de1b19a7c' THEN
    RAISE EXCEPTION 'adr069: submit_display_day_closing_v4 live body drifted';
  END IF;
END
$guard$;

CREATE TYPE public.stock_declaration_source AS ENUM ('staff', 'delight_reserve_expiry', 'closing_rule');
COMMENT ON TYPE public.stock_declaration_source IS
  'ADR-069 : origine d''une déclaration de stock. staff = saisie humaine ; delight_reserve_expiry = '
  'réserve Morning Delight expirée au comptage ; closing_rule = règle de fin de journée d''un comptage v3.';

ALTER TABLE public.stock_declarations
  ADD COLUMN source public.stock_declaration_source NOT NULL DEFAULT 'staff';
COMMENT ON COLUMN public.stock_declarations.source IS
  'ADR-069 : staff (saisie du personnel) ou perte automatique (delight_reserve_expiry, closing_rule).';

UPDATE public.stock_declarations d SET source = 'delight_reserve_expiry'
 WHERE EXISTS (SELECT 1 FROM public.audit_logs a
                WHERE a.entity_type = 'stock_declarations' AND a.entity_id = d.id
                  AND a.action = 'stock.declaration_submitted'
                  AND a.metadata->>'source' = 'delight_reserve_expiry');

UPDATE public.stock_declarations d SET source = 'closing_rule'
 WHERE d.source = 'staff'
   AND EXISTS (SELECT 1 FROM public.display_day_closing_items i
                 JOIN public.display_day_closings c ON c.id = i.closing_id
                WHERE i.waste_declaration_id = d.id AND c.request->>'version' = '3');

CREATE FUNCTION public.submit_display_day_closing_v5(p_business_day date, p_items jsonb, p_idempotency_key uuid)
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
  -- ADR-069 : la perte automatique porte sa source ; `declared_by` reste
  -- l'auteur du comptage (qui a déclenché l'expiration), pas son auteur réel.
  INSERT INTO public.stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
   idempotency_key,display_withdrawal_applied,source)
  VALUES('display_waste',v_res.product_id,v_rest,v_rest,'expired','expired',v_actor,
   md5('display-reserve-expiry:'||v_res.id::text||':'||v_id::text)::uuid,true,'delight_reserve_expiry') RETURNING id INTO v_expiry;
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

REVOKE ALL ON FUNCTION public.submit_display_day_closing_v5(date, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_display_day_closing_v5(date, jsonb, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_display_day_closing_v5(date, jsonb, uuid) TO authenticated, service_role;

-- La v4 devient un relais : même signature, mêmes droits (CREATE OR REPLACE
-- les conserve). La v3, relais vers la v4, suit donc aussi la v5.
CREATE OR REPLACE FUNCTION public.submit_display_day_closing_v4(p_business_day date, p_items jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.submit_display_day_closing_v5(p_business_day, p_items, p_idempotency_key)
$function$;
COMMENT ON FUNCTION public.submit_display_day_closing_v4(date, jsonb, uuid) IS
  'ADR-069 : relais vers submit_display_day_closing_v5, gardé pour les caisses non mises à jour.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
