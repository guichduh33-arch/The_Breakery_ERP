-- ADR-058, lot L1a, spécification 058x sections 4, 10 et 11 — mise en
-- vitrine.
--
-- Mise en vitrine (famille `add_display_stock`) :
--    `stock_private.add_display_stock_v3` (neuve) reprend le corps LIVE de
--    `stock_private.add_display_stock_v2` (pg_get_functiondef, dev V3,
--    2026-12-07) et refuse un produit `display_feed = 'production'` avec
--    `display_fed_by_production` : la production l'alimente déjà, une même
--    pièce entrerait deux fois. Droit inchangé (`display.manage`), produits
--    `manual` seulement (section 11).
--    `add_display_stock_v5` (neuve) est l'enveloppe publiée, même masquage
--    que la v4. `add_display_stock_v4` devient un relais vers la v5 (même
--    contrat). `stock_private.add_display_stock_v2` n'a plus d'appelant : supprimée.
--
-- Le relais est retiré par une migration à part, après installation
-- vérifiée de toutes les caisses (lot L5).

CREATE FUNCTION stock_private.add_display_stock_v3(p_product_id uuid, p_quantity numeric, p_reason text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid               UUID := auth.uid();
  v_profile_id        UUID;
  v_is_display        BOOLEAN;
  v_feed              display_feed;
  v_existing_movement UUID;
  v_movement_id       UUID;
  v_new_qty           NUMERIC(10,3);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.has_permission(v_uid, 'display.manage') THEN
    RAISE EXCEPTION 'forbidden: display.manage required' USING ERRCODE = 'P0003';
  END IF;

  SELECT id INTO v_profile_id
    FROM user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL
   LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'quantity_must_be_positive' USING ERRCODE = 'P0001';
  END IF;

  SELECT is_display_item, display_feed INTO v_is_display, v_feed
    FROM products
   WHERE id = p_product_id;
  IF v_is_display IS NULL THEN
    RAISE EXCEPTION 'product_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_is_display = FALSE THEN
    RAISE EXCEPTION 'not_a_display_item' USING ERRCODE = 'P0002';
  END IF;
  -- ADR-058 décision 3 : la production enregistrée alimente déjà ce produit.
  IF v_feed = 'production' THEN
    RAISE EXCEPTION 'display_fed_by_production' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_movement
      FROM display_movements
     WHERE idempotency_key = p_idempotency_key
     LIMIT 1;
    IF v_existing_movement IS NOT NULL THEN
      SELECT quantity INTO v_new_qty FROM display_stock WHERE product_id = p_product_id;
      RETURN jsonb_build_object(
        'product_id',         p_product_id,
        'new_display_stock',  COALESCE(v_new_qty, 0),
        'idempotent_replay',  TRUE
      );
    END IF;
  END IF;

  BEGIN
    INSERT INTO display_movements (
      product_id, movement_type, quantity, reason, created_by, idempotency_key
    ) VALUES (
      p_product_id, 'stock_in', p_quantity, p_reason, v_profile_id, p_idempotency_key
    ) RETURNING id INTO v_movement_id;

    INSERT INTO display_stock (product_id, quantity, updated_at)
    VALUES (p_product_id, p_quantity, now())
    ON CONFLICT (product_id) DO UPDATE
      SET quantity   = display_stock.quantity + EXCLUDED.quantity,
          updated_at = now()
    RETURNING quantity INTO v_new_qty;

    INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
    VALUES (
      'display.add', 'display_movement', v_movement_id,
      jsonb_build_object(
        'product_id',        p_product_id,
        'quantity',          p_quantity,
        'reason',            p_reason,
        'new_display_stock', v_new_qty,
        'idempotency_key',   p_idempotency_key
      ),
      v_profile_id
    );

    RETURN jsonb_build_object(
      'product_id',         p_product_id,
      'new_display_stock',  v_new_qty,
      'idempotent_replay',  FALSE
    );

  EXCEPTION WHEN unique_violation THEN
    SELECT quantity INTO v_new_qty FROM display_stock WHERE product_id = p_product_id;
    RETURN jsonb_build_object(
      'product_id',         p_product_id,
      'new_display_stock',  COALESCE(v_new_qty, 0),
      'idempotent_replay',  TRUE
    );
  END;
END;
$function$;

REVOKE ALL ON FUNCTION stock_private.add_display_stock_v3(uuid, numeric, text, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.add_display_stock_v5(p_product_id uuid, p_quantity numeric, p_reason text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
 RETURN stock_private.mask_stock_payload(stock_private.add_display_stock_v3(p_product_id,p_quantity,p_reason,p_idempotency_key));
EXCEPTION WHEN OTHERS THEN
 IF NOT public.can_view_business_day_v2(current_date)
    AND (SQLERRM ~* '(stock|shortage)' OR COALESCE(SQLERRM,'') ~* 'have [0-9]')
 THEN RAISE EXCEPTION 'stock_operation_rejected' USING ERRCODE=SQLSTATE; END IF;
 RAISE;
END $function$;

REVOKE EXECUTE ON FUNCTION public.add_display_stock_v5(uuid, numeric, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.add_display_stock_v5(uuid, numeric, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.add_display_stock_v5(uuid, numeric, text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.add_display_stock_v4(p_product_id uuid, p_quantity numeric, p_reason text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.add_display_stock_v5(p_product_id, p_quantity, p_reason, p_idempotency_key)
$function$;

COMMENT ON FUNCTION public.add_display_stock_v4(uuid, numeric, text, uuid) IS
  'ADR-058 : relais vers add_display_stock_v5, retiré après installation vérifiée (lot L5).';

DROP FUNCTION stock_private.add_display_stock_v2(uuid, numeric, text, uuid);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
