-- Deux gestes laissaient une trace absente ou incomplète (constat du 2026-12-30).
--
-- 1. Un compte porteur de `products.update` peut écrire directement dans
--    `products` ou `categories` par l'API, sans passer par une RPC : aucune
--    trace. Le trigger ne se déclenche que pour une écriture DIRECTE. Une RPC
--    SECURITY DEFINER s'exécute sous son propriétaire et garde sa propre trace,
--    donc pas de doublon.
-- 2. Une remise de ligne n'était tracée que par `order.discount_applied`, sans la
--    ligne ni le montant. Un trigger sur `order_items` couvre tous les parcours
--    de vente sans toucher aux RPC d'encaissement.

CREATE TRIGGER audit_direct_write AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'service_role'))
  EXECUTE FUNCTION public.audit_business_row_change_v1('product',
    'id,sku,name,category_id,retail_price,wholesale_price,cost_price,combo_base_price,image_url,is_active,is_favorite,visible_on_pos,available_for_sale,product_type,unit,min_stock_threshold,default_shelf_life_hours,target_gross_margin_pct,is_semi_finished,track_inventory,deduct_stock,is_display_item,parent_product_id,deleted_at');

CREATE TRIGGER audit_direct_write AFTER INSERT OR UPDATE OR DELETE ON public.categories
  FOR EACH ROW WHEN (current_user IN ('authenticated', 'service_role'))
  EXECUTE FUNCTION public.audit_business_row_change_v1('category',
    'id,name,slug,sort_order,is_active,dispatch_station,kds_station,show_in_pos,category_type,deleted_at');

CREATE FUNCTION public.audit_line_discount_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
  -- Un document historique importé n'est pas une remise accordée aujourd'hui.
  IF v_order.is_historical_import THEN RETURN NULL; END IF;
  INSERT INTO public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
  VALUES (COALESCE(public.get_current_profile_id(), v_order.served_by),
    'order.line_discount', 'orders', NEW.order_id,
    jsonb_strip_nulls(jsonb_build_object(
      'order_number', v_order.order_number,
      'order_item_id', NEW.id,
      'product_id', NEW.product_id,
      'item_name', NEW.name_snapshot,
      'quantity', NEW.quantity,
      'line_total', NEW.line_total,
      'discount_amount', NEW.discount_amount,
      'previous_discount_amount', CASE WHEN TG_OP = 'UPDATE' THEN OLD.discount_amount END,
      'discount_type', NEW.discount_type,
      'discount_value', NEW.discount_value,
      'discount_reason', NEW.discount_reason,
      'authorized_by', v_order.discount_authorized_by)));
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION public.audit_line_discount_v1() IS
  'Trace chaque remise de ligne : article, montant, type, motif. Complète order.discount_applied.';
REVOKE ALL ON FUNCTION public.audit_line_discount_v1() FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TRIGGER audit_line_discount_insert AFTER INSERT ON public.order_items
  FOR EACH ROW WHEN (NEW.discount_amount > 0)
  EXECUTE FUNCTION public.audit_line_discount_v1();
CREATE TRIGGER audit_line_discount_update AFTER UPDATE OF discount_amount ON public.order_items
  FOR EACH ROW WHEN (OLD.discount_amount IS DISTINCT FROM NEW.discount_amount)
  EXECUTE FUNCTION public.audit_line_discount_v1();
