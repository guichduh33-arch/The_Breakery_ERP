-- ADR-058, lot L1b, spécification 058x sections 3, 6.2, 6.4 et 10 — perte du
-- comptage sans refus de quantité, ancien comptage derrière l'interrupteur.
--
-- 1. `stock_private.submit_day_waste_v2` (helper interne, aucun grant
--    applicatif) est remplacé EN PLACE sous garde d'empreinte du corps live
--    (pg_get_functiondef, dev V3, 2026-12-07) : il ne refuse plus une vitrine
--    insuffisante (`insufficient_display_stock`). La vitrine peut devenir
--    négative (section 3). Le reste du corps est inchangé.
-- 2. `submit_display_day_closing_v2` (publiée, appelée par la caisse
--    installée) garde son contrat ancien tant que l'interrupteur est éteint
--    et refuse avec `pos_update_required` une fois allumé (section 10). Sur le
--    précédent des relais publiés, son corps live est déplacé, à l'identique
--    (garde d'empreinte, seul l'en-tête change), dans
--    `stock_private.submit_display_day_closing_legacy_v1`, et la v2 devient un
--    relais qui teste l'interrupteur puis délègue. Un rejeu idempotent d'un
--    comptage ancien est aussi refusé une fois l'interrupteur allumé.

DO $guard$
DECLARE
  v_src text;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(
    'stock_private.submit_day_waste_v2(uuid,numeric,text,uuid,waste_reason)'::regprocedure), E'\r', ''),
    '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> '261feae75ae413e190cb9d52c1b3f916' THEN
    RAISE EXCEPTION 'adr058: submit_day_waste_v2 live body drifted (md5 %)', md5(v_src);
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION stock_private.submit_day_waste_v2(p_product_id uuid, p_quantity numeric, p_reason text, p_key uuid, p_waste_reason waste_reason)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_expected numeric; v_id uuid; v_movement uuid;
BEGIN
 IF p_waste_reason IS NULL THEN RAISE EXCEPTION 'waste_reason_required' USING ERRCODE='22023'; END IF;
 SELECT quantity INTO v_expected FROM public.display_stock WHERE product_id=p_product_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'display_stock_not_found' USING ERRCODE='P0002'; END IF;
 /* ADR-058 : la vitrine insuffisante ne refuse plus la perte. */
 INSERT INTO public.stock_declarations(operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,
  idempotency_key,display_withdrawal_applied)
 VALUES('display_waste',p_product_id,p_quantity,v_expected,p_reason,p_waste_reason,v_actor,p_key,true) RETURNING id INTO v_id;
 INSERT INTO public.display_movements(product_id,movement_type,quantity,reason,created_by,idempotency_key,
  reference_type,reference_id)
 VALUES(p_product_id,'waste',-p_quantity,p_reason,v_actor,v_id,'stock_declaration',v_id) RETURNING id INTO v_movement;
 UPDATE public.display_stock SET quantity=quantity-p_quantity,updated_at=now() WHERE product_id=p_product_id;
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload) VALUES
 (v_actor,'display.waste','display_movement',v_movement,
  jsonb_build_object('declaration_id',v_id,'declared_by',v_actor),
  jsonb_build_object('product_id',p_product_id,'quantity',-p_quantity,'reason',p_reason,'waste_reason',p_waste_reason)),
 (v_actor,'stock.declaration_submitted','stock_declarations',v_id,
  jsonb_build_object('operation','display_waste'),
  jsonb_build_object('product_id',p_product_id,'quantity',p_quantity,'reason',p_reason,'waste_reason',p_waste_reason));
 RETURN v_id;
END $function$;

DO $move$
DECLARE
  v_src text;
  v_new text;
  v_head text := 'CREATE OR REPLACE FUNCTION public.submit_display_day_closing_v2(';
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(
    'public.submit_display_day_closing_v2(date,jsonb,uuid)'::regprocedure), E'\r', ''),
    '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> '7e7c6de6eee032573b413a010a951d33' THEN
    RAISE EXCEPTION 'adr058: submit_display_day_closing_v2 live body drifted (md5 %)', md5(v_src);
  END IF;
  IF position(v_head IN v_src) <> 1 THEN
    RAISE EXCEPTION 'adr058: unexpected header for submit_display_day_closing_v2';
  END IF;
  v_new := 'CREATE FUNCTION stock_private.submit_display_day_closing_legacy_v1('
           || substr(v_src, length(v_head) + 1);
  EXECUTE v_new;
END
$move$;

REVOKE ALL ON FUNCTION stock_private.submit_display_day_closing_legacy_v1(date, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION stock_private.submit_display_day_closing_legacy_v1(date, jsonb, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.submit_display_day_closing_v2(p_business_day date, p_items jsonb, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF stock_private.display_count_active_v1() THEN
    RAISE EXCEPTION 'pos_update_required' USING ERRCODE = 'P0001';
  END IF;
  RETURN stock_private.submit_display_day_closing_legacy_v1(p_business_day, p_items, p_idempotency_key);
END
$function$;

COMMENT ON FUNCTION public.submit_display_day_closing_v2(date, jsonb, uuid) IS
  'ADR-058 : comptage ancien, servi tant que display_count_blocks_close est faux ; retiré au lot L5.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
