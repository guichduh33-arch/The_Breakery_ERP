-- ADR-058, lot L1b, spécification 058x sections 6.2 et 9 — lecture sans
-- quantité de vitrine, et geste d'activation du comptage neuf.
--
-- 1. `get_operational_products_v4` (neuve), tirée du corps live de la v3 :
--    la quantité de vitrine (`display_stock.quantity`) n'est rendue qu'à qui
--    peut voir le stock (famille `can_view_stock`, v2, celle des politiques
--    RLS de `display_stock` / `display_movements`) ; sinon l'objet garde sa
--    forme avec `quantity` NULL. `is_sellable` est vrai pour tout produit de
--    vitrine. Le reste du contrat est inchangé (dont `current_stock`, rendu au
--    propriétaire). `get_operational_products_v3` et son relais v2 gardent
--    leur contrat, quantités comprises, jusqu'au retrait (section 10).
--    Les politiques RLS de `display_stock` et `display_movements` portent déjà
--    une politique restrictive `can_view_stock_v2()` (relevé du 2026-12-07) :
--    rien à ajouter.
-- 2. `activate_display_count_v1` (neuve), propriétaire seulement : amorçage et
--    allumage dans la même transaction. Chaque produit de vitrine du comptage
--    ancien du jour métier D (dernière révision, D = veille ou jour courant)
--    est remis à son reste compté par un `count_adjustment` (motif
--    « amorçage ADR-058 »), puis `display_count_blocks_close` passe à vrai.
--    Un produit absent de ce comptage garde son solde. Idempotente : allumé,
--    l'appel ne fait rien et le dit.

CREATE FUNCTION public.get_operational_products_v4()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_visible boolean; v_display_visible boolean;
BEGIN
 IF NOT is_authenticated() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='P0003'; END IF;
 v_visible:=public.can_view_stock_v1();
 v_display_visible:=public.can_view_stock_v2();
 RETURN COALESCE((SELECT jsonb_agg(
   (to_jsonb(p)-'current_stock')||jsonb_build_object(
    'current_stock',CASE WHEN v_visible THEN p.current_stock ELSE NULL END,
    'categories',CASE WHEN c.id IS NOT NULL THEN to_jsonb(c) ELSE NULL END,
    'display_stock',CASE WHEN ds.product_id IS NULL THEN NULL ELSE
       jsonb_build_object('quantity',CASE WHEN v_display_visible THEN ds.quantity ELSE NULL END) END,
    'is_sellable',CASE WHEN COALESCE(p.is_display_item,false) THEN true
       WHEN NOT COALESCE(p.track_inventory,true) THEN true
       ELSE COALESCE(p.current_stock,0)>0 END,
    'has_variants',EXISTS(SELECT 1 FROM products v WHERE v.parent_product_id=p.id
        AND v.is_active AND v.deleted_at IS NULL))
   ORDER BY p.name,p.id)
 FROM products p LEFT JOIN categories c ON c.id=p.category_id
 LEFT JOIN display_stock ds ON ds.product_id=p.id
 WHERE p.deleted_at IS NULL AND
   (NOT has_permission(auth.uid(),'inventory.production.kitchen')
     OR has_permission(auth.uid(),'products.read') OR has_permission(auth.uid(),'inventory.read'))),'[]'::jsonb);
END $function$;

REVOKE ALL ON FUNCTION public.get_operational_products_v4() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_operational_products_v4() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_operational_products_v4() TO authenticated, service_role;

CREATE FUNCTION public.activate_display_count_v1(p_business_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_actor uuid:=public.get_current_profile_id(); v_active boolean; v_closing public.display_day_closings%ROWTYPE;
 v_line record; v_current numeric; v_delta numeric; v_n int:=0;
BEGIN
 IF v_actor IS NULL OR NOT public.is_business_owner_v1() THEN
  RAISE EXCEPTION 'owner_required' USING ERRCODE='P0003'; END IF;
 IF p_business_day IS NULL THEN RAISE EXCEPTION 'business_day_required' USING ERRCODE='22023'; END IF;
 SELECT display_count_blocks_close INTO v_active FROM public.business_config ORDER BY id LIMIT 1 FOR UPDATE;
 IF COALESCE(v_active,false) THEN
  RETURN jsonb_build_object('active',true,'adjusted',0,'idempotent_replay',true);
 END IF;
 IF p_business_day NOT BETWEEN current_date-1 AND current_date THEN
  RAISE EXCEPTION 'invalid_business_day' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('display-day:'||p_business_day::text,0));
 SELECT * INTO v_closing FROM public.display_day_closings WHERE business_day=p_business_day
  ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'display_bootstrap_count_required' USING ERRCODE='P0002'; END IF;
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
 UPDATE public.business_config SET display_count_blocks_close=true,updated_at=now();
 PERFORM set_config('breakery.display_count_activation','',true);
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'display.count_activated','display_day_closings',v_closing.id,
  jsonb_build_object('business_day',p_business_day,'bootstrap_closing_id',v_closing.id,'revision',v_closing.revision),
  jsonb_build_object('adjusted_products',v_n));
 RETURN jsonb_build_object('active',true,'bootstrap_closing_id',v_closing.id,'adjusted',v_n,'idempotent_replay',false);
END $function$;

REVOKE ALL ON FUNCTION public.activate_display_count_v1(date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.activate_display_count_v1(date) FROM anon;
GRANT EXECUTE ON FUNCTION public.activate_display_count_v1(date) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
