-- ADR-058, lot L3 (back-office), spécification 058x sections 2 et 11 —
-- réglages de vitrine d'un produit et drapeau du combo Delight.
--
-- `authenticated` n'a aucun droit d'écriture sur les colonnes de vitrine de
-- `products` (lecture seule, 20261207000019) : le back-office les règle par
-- ces deux RPC, réservées au propriétaire (famille `is_business_owner`,
-- refus `owner_required` / P0003, comme `correct_display_day_count_v3` et
-- `activate_display_count_v1`). Aucune session PIN exigée : geste du
-- back-office.
--
-- 1. `set_product_display_settings_v1` : règle de fin de journée, durée
--    maximale (NULL = aucune, sinon > 0), alimentation et place au comptage
--    d'un produit de vitrine (`is_display_item`). Refus : produit absent ou
--    supprimé (`product_not_found`), produit hors vitrine
--    (`not_display_item`), réglage manquant (`display_settings_required`),
--    durée ≤ 0 (`invalid_display_max_age`).
-- 2. `set_delight_combo_v1` : pose ou retire `is_delight_combo` sur un
--    produit `product_type = 'combo'` (`not_combo` sinon).
--
-- Les deux verrouillent la ligne produit, n'écrivent que si la valeur change
-- (un appel sans changement ne laisse aucune trace et rend `changed = false`)
-- et tracent dans `audit_logs` : `actor_id` = profil (`get_current_profile_id`,
-- résolu par `auth_user_id = auth.uid()`, jamais `auth.uid()`), `metadata` =
-- contexte, `payload` = diff avant/après. Style des actions produit
-- existantes : `product.<geste>`, `entity_type = 'product'`.

CREATE FUNCTION public.set_product_display_settings_v1(
  p_product_id uuid,
  p_day_end_rule public.display_day_end_rule,
  p_max_age_hours integer,
  p_feed public.display_feed,
  p_count_mode public.display_count_mode)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_p public.products%ROWTYPE;
 v_before jsonb; v_after jsonb; v_changed boolean;
BEGIN
 IF v_actor IS NULL OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'owner_required' USING ERRCODE='P0003'; END IF;
 IF p_product_id IS NULL OR p_day_end_rule IS NULL OR p_feed IS NULL OR p_count_mode IS NULL THEN
  RAISE EXCEPTION 'display_settings_required' USING ERRCODE='22023'; END IF;
 IF p_max_age_hours IS NOT NULL AND p_max_age_hours<=0 THEN
  RAISE EXCEPTION 'invalid_display_max_age' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_p FROM public.products WHERE id=p_product_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found' USING ERRCODE='P0002'; END IF;
 IF NOT COALESCE(v_p.is_display_item,false) THEN
  RAISE EXCEPTION 'not_display_item' USING ERRCODE='P0001'; END IF;
 v_before:=jsonb_build_object('display_day_end_rule',v_p.display_day_end_rule,
  'display_max_age_hours',v_p.display_max_age_hours,'display_feed',v_p.display_feed,
  'display_count_mode',v_p.display_count_mode);
 v_after:=jsonb_build_object('display_day_end_rule',p_day_end_rule,
  'display_max_age_hours',p_max_age_hours,'display_feed',p_feed,'display_count_mode',p_count_mode);
 v_changed:=v_before IS DISTINCT FROM v_after;
 IF v_changed THEN
  UPDATE public.products SET display_day_end_rule=p_day_end_rule,display_max_age_hours=p_max_age_hours,
   display_feed=p_feed,display_count_mode=p_count_mode,updated_at=now()
  WHERE id=p_product_id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
  VALUES(v_actor,'product.display_settings_updated','product',p_product_id,
   jsonb_build_object('product_name',v_p.name,'source','backoffice','adr','ADR-058'),
   jsonb_build_object('before',v_before,'after',v_after));
 END IF;
 RETURN jsonb_build_object('product_id',p_product_id,'name',v_p.name,'is_display_item',true)
  ||v_after||jsonb_build_object('changed',v_changed);
END $function$;

REVOKE ALL ON FUNCTION public.set_product_display_settings_v1(uuid, public.display_day_end_rule, integer, public.display_feed, public.display_count_mode) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_product_display_settings_v1(uuid, public.display_day_end_rule, integer, public.display_feed, public.display_count_mode) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_product_display_settings_v1(uuid, public.display_day_end_rule, integer, public.display_feed, public.display_count_mode) TO authenticated, service_role;

CREATE FUNCTION public.set_delight_combo_v1(p_combo_id uuid, p_is_delight boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_p public.products%ROWTYPE; v_changed boolean;
BEGIN
 IF v_actor IS NULL OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'owner_required' USING ERRCODE='P0003'; END IF;
 IF p_combo_id IS NULL OR p_is_delight IS NULL THEN
  RAISE EXCEPTION 'delight_flag_required' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_p FROM public.products WHERE id=p_combo_id AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found' USING ERRCODE='P0002'; END IF;
 IF v_p.product_type IS DISTINCT FROM 'combo' THEN
  RAISE EXCEPTION 'not_combo' USING ERRCODE='P0001'; END IF;
 v_changed:=v_p.is_delight_combo IS DISTINCT FROM p_is_delight;
 IF v_changed THEN
  UPDATE public.products SET is_delight_combo=p_is_delight,updated_at=now() WHERE id=p_combo_id;
  INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
  VALUES(v_actor,'product.delight_combo_updated','product',p_combo_id,
   jsonb_build_object('product_name',v_p.name,'source','backoffice','adr','ADR-058'),
   jsonb_build_object('before',jsonb_build_object('is_delight_combo',v_p.is_delight_combo),
    'after',jsonb_build_object('is_delight_combo',p_is_delight)));
 END IF;
 RETURN jsonb_build_object('product_id',p_combo_id,'name',v_p.name,'product_type',v_p.product_type,
  'is_delight_combo',p_is_delight,'changed',v_changed);
END $function$;

REVOKE ALL ON FUNCTION public.set_delight_combo_v1(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_delight_combo_v1(uuid, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_delight_combo_v1(uuid, boolean) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
