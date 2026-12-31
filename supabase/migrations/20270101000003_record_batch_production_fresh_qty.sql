-- ADR-079 — `record_batch_production_v15` : la v14, plus `fresh_qty` par ligne, plus
-- la correction de date. Le cœur pose `production_date` APRÈS le versement :
-- une production datée d'un jour déjà compté entrait en vitrine malgré
-- l'ADR-067.
--
-- La v14 devient un relais vers la v15 : l'écran de production de la cuisine
-- l'appelle côté serveur, et un onglet de back-office ouvert pendant la
-- publication aussi. Même signature ; la réponse gagne `fresh_uses`.

CREATE FUNCTION stock_private.record_batch_production_v15(p_batch jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_result  jsonb;
  v_actor   uuid;
  v_item    jsonb;
  v_idx     int;
  v_id      uuid;
  v_closing uuid;
  v_back    numeric;
  v_use     jsonb;
  v_uses    jsonb := '[]'::jsonb;
BEGIN
  -- Droits, forme du lot, stock général et rejeu : le cœur les contrôle.
  v_result := stock_private.record_batch_production_v13(p_batch, p_items);
  IF (v_result->>'idempotent_replay')::boolean THEN
    RETURN v_result || jsonb_build_object('fresh_uses', v_uses);
  END IF;
  SELECT id INTO v_actor FROM user_profiles WHERE auth_user_id = auth.uid() AND deleted_at IS NULL;

  -- Date déclarée sur un jour déjà compté : le cœur a versé avant de poser la
  -- date, on retire ce versement (ADR-067, décision 1).
  IF NULLIF(p_batch->>'production_date', '') IS NOT NULL THEN
    SELECT id INTO v_closing FROM display_day_closings
     WHERE business_day = (p_batch->>'production_date')::timestamptz::date
     ORDER BY revision DESC LIMIT 1;
  END IF;

  -- Le cœur renvoie les productions dans l'ordre des lignes reçues.
  FOR v_idx IN 0 .. jsonb_array_length(p_items) - 1 LOOP
    v_item := p_items->v_idx;
    v_id := (v_result->'production_records'->v_idx->>'production_id')::uuid;

    IF v_closing IS NOT NULL THEN
      v_back := stock_private.feed_display_from_production_v1(v_id, v_actor, true);
      IF v_back <> 0 THEN
        INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
        SELECT v_actor, 'display.production_feed_skipped', 'production_records', v_id,
               jsonb_build_object('reason', 'display_day_already_counted', 'closing_id', v_closing,
                                  'production_number', pr.production_number),
               jsonb_build_object('product_id', pr.product_id, 'quantity', -v_back)
          FROM production_records pr WHERE pr.id = v_id;
      END IF;
    END IF;

    IF v_item ? 'fresh_qty' THEN
      IF jsonb_typeof(v_item->'fresh_qty') <> 'number' THEN
        RAISE EXCEPTION 'invalid_fresh_qty' USING ERRCODE = 'P0001';
      END IF;
      v_use := stock_private.use_fresh_display_pieces_v1(v_id, v_actor, (v_item->>'fresh_qty')::numeric);
      IF v_use IS NOT NULL THEN
        v_uses := v_uses || jsonb_build_array(v_use);
      END IF;
    END IF;
  END LOOP;
  RETURN v_result || jsonb_build_object('fresh_uses', v_uses);
END
$function$;
REVOKE ALL ON FUNCTION stock_private.record_batch_production_v15(jsonb, jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.record_batch_production_v15(p_batch jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 RETURN stock_private.mask_stock_payload(stock_private.record_batch_production_v15(p_batch,p_items));
EXCEPTION WHEN OTHERS THEN
 IF NOT public.can_view_business_day_v2(current_date)
    AND (SQLERRM ~* '(stock|shortage)' OR COALESCE(SQLERRM,'') ~* 'have [0-9]')
 THEN RAISE EXCEPTION 'stock_operation_rejected' USING ERRCODE=SQLSTATE; END IF;
 RAISE;
END $function$;
REVOKE EXECUTE ON FUNCTION public.record_batch_production_v15(jsonb, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.record_batch_production_v15(jsonb, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_batch_production_v15(jsonb, jsonb) TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

COMMENT ON FUNCTION public.record_batch_production_v15(jsonb, jsonb) IS
  'Production par lot. Ligne : fresh_qty (facultatif) = pièces du produit de base prises en vitrine (ADR-079).';
DO $guard$
BEGIN
  IF md5(pg_get_functiondef('public.record_batch_production_v14(jsonb,jsonb)'::regprocedure))
     <> '85a7449079c5644d85f6ee7b8191315b' THEN
    RAISE EXCEPTION 'adr079_batch_production_body_drift';
  END IF;
END
$guard$;

-- CREATE OR REPLACE garde les droits en place.
CREATE OR REPLACE FUNCTION public.record_batch_production_v14(p_batch jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT public.record_batch_production_v15(p_batch, p_items);
$function$;
COMMENT ON FUNCTION public.record_batch_production_v14(jsonb, jsonb) IS
  'Relais vers la version suivante, gardé pour la production cuisine et les onglets ouverts (ADR-079).';
