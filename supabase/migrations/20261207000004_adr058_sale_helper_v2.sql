-- ADR-058, lot L1a, spécification 058x section 5 — helper de vente neuf.
--
-- 1. `_record_sale_stock_v2` (neuf). Corps repris du corps LIVE de
--    `_record_sale_stock_v1` (pg_get_functiondef, dev V3, 2026-12-07), avec :
--    - plus aucun refus pour vitrine insuffisante (décision 3) : un produit de
--      vitrine hors B2B écrit `sale` et diminue `display_stock`, même sous zéro ;
--    - deux arguments neufs, en fin de signature :
--      `p_display_source` (`display` | `delight_reserve`) : la source de la
--      vitrine, décidée par l'appelant (le helper ne connaît pas le combo) ;
--      `p_offline_replay` : rejeu hors ligne d'une vente déjà encaissée ;
--    - source `delight_reserve` (composant de combo Delight) : la pièce sort de
--      la réserve du jour métier courant, pas de la vitrine. `display_stock` ne
--      bouge pas (la pièce a quitté la vitrine au `reserve_transfer`) ; la trace
--      est un mouvement `sale` de `reference_type 'delight_reserve'`, référence
--      = la commande. Réserve insuffisante : refus `delight_reserve_exhausted`,
--      SQLSTATE P0017, sans quantité (P0017 n'est utilisé par aucun corps live
--      ni aucun fichier du dépôt au 2026-12-07 ; le masquage des erreurs
--      d'argent ne réécrit que P0002 et relance tout autre code tel quel).
--      Au rejeu hors ligne, la vente est acceptée : la réserve tombe à zéro,
--      le mouvement de réserve porte la seule quantité prise, et le manque est
--      écrit à part dans `audit_logs` (`delight_reserve.shortfall`).
--    Le stock général et le B2B ne changent pas.
--    Lecture du journal : un mouvement de `reference_type 'delight_reserve'`
--    ne touche pas `display_stock` ; une somme du journal qui veut retrouver
--    le solde de vitrine doit l'exclure.
--    `_record_sale_stock_v1` est supprimé par la migration
--    `20261207000006_adr058_sale_helper_callers.sql`, dans la même migration
--    que le passage de tous ses appelants au neuf.
--
-- La restitution (void/refund) suit dans
-- `20261207000005_adr058_restore_sale_stock_delight.sql` (fichier découpé
-- pour rester sous ~12 KB).

CREATE FUNCTION public._record_sale_stock_v2(p_product_id uuid, p_quantity numeric, p_reference_id uuid, p_created_by uuid, p_reason text, p_movement_type movement_type DEFAULT 'sale'::movement_type, p_reference_type text DEFAULT 'orders'::text, p_unit text DEFAULT NULL::text, p_allow_negative boolean DEFAULT false, p_display_source text DEFAULT 'display'::text, p_offline_replay boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_display   boolean;
  v_is_b2b       boolean;
  v_track        boolean;
  v_current      numeric;
  v_unit         text;
  v_name         text;
  v_from_reserve boolean := false;
  v_day          date := current_date;
  v_reserve_id   uuid;
  v_available    numeric := 0;
  v_taken        numeric := 0;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Invalid sale quantity % for product %', p_quantity, p_product_id;
  END IF;
  IF p_display_source IS NULL OR p_display_source NOT IN ('display', 'delight_reserve') THEN
    RAISE EXCEPTION 'invalid_display_source' USING ERRCODE = '22023';
  END IF;

  SELECT is_display_item, COALESCE(track_inventory, true), current_stock, COALESCE(p_unit, unit, 'pcs'), name
    INTO v_is_display, v_track, v_current, v_unit, v_name
    FROM products WHERE id = p_product_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product % not found', p_product_id;
  END IF;

  -- Le canal vient de la commande persistée, jamais du motif ou d'un drapeau client.
  SELECT EXISTS (SELECT 1 FROM public.orders
    WHERE id = p_reference_id AND order_type = 'b2b') INTO v_is_b2b;

  v_from_reserve := COALESCE(v_is_display, false) AND NOT v_is_b2b
                    AND p_display_source = 'delight_reserve';

  IF v_is_display AND NOT v_is_b2b THEN
    -- ADR-058 décision 3 : la vitrine ne refuse plus une vente. Seule la
    -- réserve Delight bloque, sans quantité dans le message.
    IF v_from_reserve THEN
      SELECT id, quantity_in - quantity_sold - quantity_expired
        INTO v_reserve_id, v_available
        FROM display_delight_reserve
       WHERE business_day = v_day AND product_id = p_product_id
       FOR UPDATE;
      v_available := GREATEST(COALESCE(v_available, 0), 0);
      IF v_available < p_quantity AND NOT COALESCE(p_offline_replay, false) THEN
        RAISE EXCEPTION 'delight_reserve_exhausted' USING ERRCODE = 'P0017';
      END IF;
      v_taken := LEAST(v_available, p_quantity);
    END IF;
  ELSIF v_track THEN
    IF (v_is_b2b OR NOT p_allow_negative) AND COALESCE(v_current, 0) < p_quantity THEN
      -- S61 F-2 : ERRCODE P0002 (l EF process-payment mappe P0002 -> insufficient_stock 409)
      RAISE EXCEPTION 'Insufficient stock for product % (need %, have %)',
        v_name, p_quantity, COALESCE(v_current, 0)
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO stock_movements (
    product_id, movement_type, quantity, unit, reference_type, reference_id, created_by
  ) VALUES (
    p_product_id, p_movement_type, -p_quantity, v_unit, p_reference_type, p_reference_id, p_created_by
  );

  UPDATE products
    SET current_stock = current_stock - p_quantity, updated_at = now()
    WHERE id = p_product_id
      AND COALESCE(track_inventory, true);

  IF v_is_display AND NOT v_is_b2b THEN
    IF v_from_reserve THEN
      -- Le mouvement de réserve porte ce qui a réellement quitté la réserve ;
      -- la restitution s'y fie, commande par commande.
      IF v_taken > 0 THEN
        UPDATE display_delight_reserve
           SET quantity_sold = quantity_sold + v_taken, updated_at = now()
         WHERE id = v_reserve_id;
        INSERT INTO display_movements (
          product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
        ) VALUES (
          p_product_id, p_movement_type::text::display_movement_type, -v_taken, p_reason,
          'delight_reserve', p_reference_id, p_created_by
        );
      END IF;
      IF v_taken < p_quantity THEN
        -- Rejeu hors ligne d'une vente déjà encaissée : accepté, manque tracé.
        INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
        VALUES (
          p_created_by, 'delight_reserve.shortfall', p_reference_type, p_reference_id,
          jsonb_build_object('business_day', v_day, 'product_id', p_product_id,
                             'reserve_id', v_reserve_id, 'offline_replay', true),
          jsonb_build_object('requested', p_quantity, 'taken_from_reserve', v_taken,
                             'shortfall', p_quantity - v_taken)
        );
      END IF;
    ELSE
      INSERT INTO display_movements (
        product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
      ) VALUES (
        p_product_id, p_movement_type::text::display_movement_type, -p_quantity, p_reason, 'order', p_reference_id, p_created_by
      );
      UPDATE display_stock
        SET quantity = quantity - p_quantity, updated_at = now()
        WHERE product_id = p_product_id;
      IF NOT FOUND THEN
        -- On cite la FAMILLE, jamais la version.
        RAISE EXCEPTION 'No display_stock row for display product % — run add_display_stock first', p_product_id;
      END IF;
    END IF;
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid, numeric, uuid, uuid, text, movement_type, text, text, boolean, text, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid, numeric, uuid, uuid, text, movement_type, text, text, boolean, text, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid, numeric, uuid, uuid, text, movement_type, text, text, boolean, text, boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid, numeric, uuid, uuid, text, movement_type, text, text, boolean, text, boolean) TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
