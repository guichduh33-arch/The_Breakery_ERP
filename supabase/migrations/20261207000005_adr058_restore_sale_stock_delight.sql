-- ADR-058, lot L1a, spécification 058x section 5 « Annulation et
-- remboursement » — restitution vers la réserve Delight.
--
-- `_restore_sale_stock_v1` remplacé EN PLACE (même signature, helper interne :
-- grants postgres et service_role seulement, aucun appel applicatif ;
-- précédents 20260710000107 et 20261114000004). Corps repris du corps LIVE
-- (pg_get_functiondef, dev V3, 2026-12-07), garde d'empreinte ci-dessous.
--
-- Pour un composant de combo (motif « combo display restore » des familles
-- void_order_rpc et refund_order_rpc, seuls appelants qui restituent un
-- composant de combo), la part vendue sur la réserve Delight — lue sur le
-- mouvement de vente d'origine (`reference_type 'delight_reserve'`, même
-- commande, même produit) — revient à la réserve du jour de la vente si ce
-- jour métier n'a pas encore été compté (aucun `display_day_closings` de jour
-- supérieur ou égal) ; sinon elle ne revient nulle part : la réserve a expiré.
-- La part rendue se calcule par commande (net des mouvements de réserve de
-- cette commande, qui ne portent que ce qui a réellement été pris), jamais
-- sur le total vendu de la réserve.
-- Le reste revient à la vitrine comme avant. Signature inchangée : les
-- appelants void/refund ne changent pas.
--
-- Limite connue : le motif sert à reconnaître un composant de combo, faute
-- d'argument dédié (en ajouter un changerait la signature et imposerait une
-- nouvelle version des familles void/refund).

-- Garde d'empreinte du corps live, puis remplacement.

DO $guard$
DECLARE
  v_src text;
BEGIN
  SELECT regexp_replace(replace(pg_get_functiondef(
           'public._restore_sale_stock_v1(uuid,numeric,uuid,uuid,text,movement_type,text,text,uuid)'::regprocedure),
           E'\r', ''), '[ \t]+\n', E'\n', 'g')
    INTO v_src;
  IF md5(v_src) <> '316bcfef4b8489cea701badcf4ddac62' THEN
    RAISE EXCEPTION 'adr058: _restore_sale_stock_v1 live body drifted (md5 %)', md5(v_src);
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public._restore_sale_stock_v1(p_product_id uuid, p_quantity numeric, p_reference_id uuid, p_created_by uuid, p_reason text, p_movement_type movement_type DEFAULT 'sale_void'::movement_type, p_reference_type text DEFAULT 'orders'::text, p_unit text DEFAULT NULL::text, p_display_reference_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_display   boolean;
  v_is_b2b       boolean;
  v_unit         text;
  v_order_ref    uuid;
  v_outstanding  numeric := 0;
  v_sale_day     date;
  v_from_reserve numeric := 0;
  v_fresh        numeric;
  v_reserve_id   uuid;
  v_reserve_sold numeric;
  v_back         numeric := 0;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Invalid restore quantity % for product %', p_quantity, p_product_id;
  END IF;

  SELECT COALESCE(is_display_item, false), COALESCE(p_unit, unit, 'pcs')
    INTO v_is_display, v_unit
    FROM products WHERE id = p_product_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % not found', p_product_id;
  END IF;

  INSERT INTO stock_movements (
    product_id, movement_type, quantity, unit, reference_type, reference_id, created_by
  ) VALUES (
    p_product_id, p_movement_type, p_quantity, v_unit, p_reference_type, p_reference_id, p_created_by
  );

  UPDATE products
    SET current_stock = current_stock + p_quantity, updated_at = now()
    WHERE id = p_product_id
      AND COALESCE(track_inventory, true);

  SELECT EXISTS (SELECT 1 FROM public.orders
    WHERE id = COALESCE(p_display_reference_id, p_reference_id)
      AND order_type = 'b2b') INTO v_is_b2b;

  IF v_is_display AND NOT v_is_b2b THEN
    v_order_ref := COALESCE(p_display_reference_id, p_reference_id);
    v_fresh := p_quantity;

    -- ADR-058 : un composant de combo Delight revient à la réserve d'où il est
    -- sorti, si ce jour métier n'a pas encore été compté ; sinon nulle part.
    IF p_reason ILIKE '%combo display restore%' THEN
      SELECT -COALESCE(SUM(quantity), 0),
             (MIN(created_at) FILTER (WHERE movement_type = 'sale'))::date
        INTO v_outstanding, v_sale_day
        FROM display_movements
       WHERE product_id = p_product_id
         AND reference_type = 'delight_reserve'
         AND reference_id = v_order_ref;
      v_from_reserve := LEAST(p_quantity, GREATEST(COALESCE(v_outstanding, 0), 0));

      IF v_from_reserve > 0 THEN
        v_fresh := p_quantity - v_from_reserve;
        IF NOT EXISTS (SELECT 1 FROM display_day_closings
                        WHERE business_day >= v_sale_day) THEN
          SELECT id, quantity_sold INTO v_reserve_id, v_reserve_sold
            FROM display_delight_reserve
           WHERE business_day = v_sale_day AND product_id = p_product_id
           FOR UPDATE;
          IF FOUND THEN
            /* Ce que CETTE commande a pris et pas encore rendu, jamais l'agrégat. */
            v_back := v_from_reserve;
            IF v_back > 0 THEN
              UPDATE display_delight_reserve
                 SET quantity_sold = quantity_sold - v_back, updated_at = now()
               WHERE id = v_reserve_id;
              INSERT INTO display_movements (
                product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
              ) VALUES (
                p_product_id, 'adjustment', v_back, p_reason, 'delight_reserve', v_order_ref, p_created_by
              );
            END IF;
          END IF;
        END IF;
      END IF;
    END IF;

    IF v_fresh > 0 THEN
      INSERT INTO display_movements (
        product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
      ) VALUES (
        p_product_id, 'adjustment', v_fresh, p_reason, 'order', v_order_ref, p_created_by
      );
      UPDATE display_stock
        SET quantity = quantity + v_fresh, updated_at = now()
        WHERE product_id = p_product_id;
    END IF;
  END IF;
END;
$function$;
