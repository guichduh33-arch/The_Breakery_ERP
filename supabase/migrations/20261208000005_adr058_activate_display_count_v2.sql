-- ADR-058 — activation du comptage bloquant : `activate_display_count_v2`.
--
-- Défaut de `activate_display_count_v1`, vu en production le 2026-12-08 au
-- premier essai du propriétaire : son `UPDATE public.business_config` n'a pas de
-- `WHERE`. Le rôle `authenticator` de PostgREST précharge l'extension
-- `safeupdate`, qui refuse tout UPDATE ou DELETE sans `WHERE` : l'appel du
-- back-office échoue (« UPDATE requires a WHERE clause ») et toute la
-- transaction est annulée. pgTAP ne l'a pas vu : il tourne sans `safeupdate`.
--
-- v2 = corps live de v1 (`pg_get_functiondef`), une seule différence : la ligne
-- de configuration verrouillée par le `SELECT ... FOR UPDATE` est retenue par son
-- `id` et l'UPDATE la vise. Mêmes droits, même contrat. v1 supprimée dans la
-- même migration (versionnement monotone) ; son seul appelant est le
-- back-office, basculé sur v2 dans la même PR.

CREATE FUNCTION public.activate_display_count_v2(p_business_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_active boolean; v_config_id public.business_config.id%TYPE;
 v_closing public.display_day_closings%ROWTYPE;
 v_line record; v_current numeric; v_delta numeric; v_n int:=0; v_missing text;
BEGIN
 IF v_actor IS NULL OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'owner_required' USING ERRCODE='P0003'; END IF;
 IF p_business_day IS NULL THEN RAISE EXCEPTION 'business_day_required' USING ERRCODE='22023'; END IF;
 SELECT id, display_count_blocks_close INTO v_config_id, v_active FROM public.business_config ORDER BY id LIMIT 1 FOR UPDATE;
 IF v_config_id IS NULL THEN RAISE EXCEPTION 'business_config_missing' USING ERRCODE='P0002'; END IF;
 IF COALESCE(v_active,false) THEN
  RETURN jsonb_build_object('active',true,'adjusted',0,'idempotent_replay',true);
 END IF;
 IF p_business_day NOT BETWEEN current_date-1 AND current_date THEN
  RAISE EXCEPTION 'invalid_business_day' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day:'||p_business_day::text,0));
 SELECT * INTO v_closing FROM public.display_day_closings WHERE business_day=p_business_day
  ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'display_bootstrap_count_required' USING ERRCODE='P0002'; END IF;
 -- Amorçage incomplet : un produit de vitrine actif et non exclu, absent du
 -- comptage choisi, garde un solde non nul que personne n'a compté.
 SELECT string_agg(p.name||' ('||p.id::text||')',', ' ORDER BY p.name,p.id) INTO v_missing
  FROM public.products p LEFT JOIN public.display_stock ds ON ds.product_id=p.id
  WHERE p.is_display_item AND p.deleted_at IS NULL AND COALESCE(p.is_active,true)
   AND p.display_count_mode IS DISTINCT FROM 'excluded' AND COALESCE(ds.quantity,0)<>0
   AND NOT EXISTS(SELECT 1 FROM public.display_day_closing_items i WHERE i.closing_id=v_closing.id AND i.product_id=p.id);
 IF v_missing IS NOT NULL THEN
  RAISE EXCEPTION 'display_bootstrap_incomplete' USING ERRCODE='P0001', DETAIL=v_missing; END IF;
 -- Amorçage périmé : une vente de vitrine (hors réserve Delight) postérieure à
 -- la dernière révision du comptage D (celle dont on lit les restes) les rend
 -- faux. Une correction propriétaire, plus récente, lève le refus.
 IF EXISTS(SELECT 1 FROM public.display_movements m
  WHERE m.movement_type='sale' AND m.reference_type IS DISTINCT FROM 'delight_reserve'
   AND m.created_at>v_closing.recorded_at) THEN
  RAISE EXCEPTION 'display_bootstrap_stale' USING ERRCODE='P0001',
   HINT='Correct the day count (owner correction) after the last sale, then activate'; END IF;
 FOR v_line IN SELECT i.product_id,i.remaining_qty FROM public.display_day_closing_items i
  JOIN public.products p ON p.id=i.product_id
  WHERE i.closing_id=v_closing.id AND p.is_display_item AND p.deleted_at IS NULL ORDER BY i.product_id LOOP
  INSERT INTO public.display_stock(product_id,quantity) VALUES(v_line.product_id,0) ON CONFLICT(product_id) DO NOTHING;
  SELECT quantity INTO v_current FROM public.display_stock WHERE product_id=v_line.product_id FOR UPDATE;
  v_delta:=v_line.remaining_qty-v_current;
  IF v_delta<>0 THEN
   INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,reference_type,reference_id)
   VALUES(v_line.product_id,'count_adjustment',v_delta,'amorçage ADR-058',v_actor,'display_day_closing',v_closing.id);
   UPDATE public.display_stock SET quantity=v_line.remaining_qty,updated_at=now() WHERE product_id=v_line.product_id;
   v_n:=v_n+1;
  END IF;
 END LOOP;
 PERFORM set_config('breakery.display_count_activation','on',true);
 -- `WHERE` obligatoire : `safeupdate` refuse un UPDATE sans filtre sous PostgREST.
 UPDATE public.business_config SET display_count_blocks_close=true,updated_at=now() WHERE id=v_config_id;
 PERFORM set_config('breakery.display_count_activation','',true);
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'display.count_activated','display_day_closings',v_closing.id,
  jsonb_build_object('business_day',p_business_day,'bootstrap_closing_id',v_closing.id,'revision',v_closing.revision),
  jsonb_build_object('adjusted_products',v_n));
 RETURN jsonb_build_object('active',true,'bootstrap_closing_id',v_closing.id,'adjusted',v_n,'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.activate_display_count_v2(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.activate_display_count_v2(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.activate_display_count_v2(date) TO authenticated, service_role;

DROP FUNCTION public.activate_display_count_v1(date);
