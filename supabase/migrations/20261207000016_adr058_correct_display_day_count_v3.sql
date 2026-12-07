-- ADR-058, lot L1b, spécification 058x sections 6.7, 10 et 11 — correction
-- d'un comptage par le propriétaire seulement (famille
-- `correct_display_day_count`, v3).
--
-- Corps repris du corps LIVE de la v2 (pg_get_functiondef, dev V3,
-- 2026-12-07), avec ces changements :
--   * droit : propriétaire seulement (famille `is_business_owner`,
--     `owner_required`) ; la session PIN n'est plus exigée (geste du
--     back-office, comme l'approbation des déclarations) ;
--   * mouvements de vitrine, par produit, avec d = R' − R (R = reste de la
--     révision corrigée), selon la règle saisie au comptage :
--       `keep`    → `count_adjustment` de d ;
--       `discard` → aucun ;
--       `freeze`  → `count_adjustment` de +d puis `freeze` de −d ;
--       `delight_reserve` → `count_adjustment` de +d puis `reserve_transfer`
--         de −d ; la réserve du jour métier suivant change de +d ; une baisse
--         ne prend que sur la part non vendue ni expirée, sinon
--         `reserve_already_used` ; une hausse sur une réserve déjà expirée
--         (même en partie) est refusée, `reserve_already_expired`.
--     Un produit compté en `optional` (aucune sortie de règle au comptage)
--     se corrige comme `keep`.
--     Une ligne de comptage ancien (règle inconnue) ne produit aucun
--     mouvement, comme la v2.
--   * aucune déclaration de perte n'est créée, modifiée ou rejetée ; la
--     révision garde R' (`remaining_qty`) et, pour `freeze` et
--     `delight_reserve`, la sortie corrigée (`transfer_qty`).
-- `correct_display_day_count_v2` devient un relais vers la v3 (section 10),
-- donc réservé au propriétaire.

CREATE FUNCTION public.correct_display_day_count_v3(p_closing_id uuid, p_counts jsonb, p_reason text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_source public.display_day_closings%ROWTYPE;
 v_saved public.display_day_closings%ROWTYPE; v_request jsonb; v_counts jsonb; v_id uuid;
 v_line record; v_d numeric; v_reserve public.display_delight_reserve%ROWTYPE; v_rule public.display_day_end_rule;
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
 INSERT INTO public.display_day_closings(business_day,revision,supersedes_id,recorded_by,
  correction_reason,idempotency_key,request)
 VALUES(v_source.business_day,v_source.revision+1,p_closing_id,v_actor,btrim(p_reason),p_idempotency_key,v_request)
 RETURNING id INTO v_id;
 FOR v_line IN SELECT i.*,x.remaining_qty AS new_qty
  FROM public.display_day_closing_items i JOIN jsonb_to_recordset(v_counts) x(product_id uuid,remaining_qty numeric)
  ON x.product_id=i.product_id WHERE i.closing_id=p_closing_id ORDER BY i.product_id LOOP
  v_d:=v_line.new_qty-v_line.remaining_qty;
  -- Un produit compté en `optional` n'a eu aucune sortie de règle : il se
  -- corrige comme `keep` (section 6.4 point 3).
  v_rule:=CASE WHEN v_line.day_end_rule IS NOT NULL AND v_line.count_mode IS DISTINCT FROM 'required'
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
  jsonb_build_object('business_day',v_source.business_day,'supersedes_id',p_closing_id,'reason',btrim(p_reason),'version',3),
  jsonb_build_object('counts',v_counts));
 RETURN jsonb_build_object('closing_id',v_id,'business_day',v_source.business_day,
  'revision',v_source.revision+1,'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.correct_display_day_count_v3(uuid, jsonb, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.correct_display_day_count_v3(uuid, jsonb, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.correct_display_day_count_v3(uuid, jsonb, text, uuid) TO authenticated, service_role;

DO $guard$
DECLARE
  v_src text;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(
    'public.correct_display_day_count_v2(uuid,jsonb,text,uuid)'::regprocedure), E'\r', ''),
    '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> 'e90631b5096d3707f0ebee9ba5180b18' THEN
    RAISE EXCEPTION 'adr058: correct_display_day_count_v2 live body drifted (md5 %)', md5(v_src);
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.correct_display_day_count_v2(p_closing_id uuid, p_counts jsonb, p_reason text, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.correct_display_day_count_v3(p_closing_id, p_counts, p_reason, p_idempotency_key)
$function$;

COMMENT ON FUNCTION public.correct_display_day_count_v2(uuid, jsonb, text, uuid) IS
  'ADR-058 : relais vers correct_display_day_count_v3 (propriétaire seulement), retiré au lot L5.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
