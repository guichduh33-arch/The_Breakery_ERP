-- ADR-079, décisions 1 et 2 — pièces fraîches utilisées par une production.
--
-- 1. Helper de versement en vitrine (`stock_private`, aucun appel applicatif),
--    remplacé en place comme en 20261210000002 : l'annulation rend aussi les
--    pièces fraîches, sauf si un comptage a compté ce produit depuis. Corps de
--    départ : le corps live, identique sur dev et prod ; la garde ci-dessous
--    refuse de remplacer un corps différent.
-- 2. Helper neuf `use_fresh_display_pieces_v1` : sort les pièces de la vitrine
--    du produit de base. Le stock général n'est pas touché : la recette l'a
--    déjà consommé.

DO $guard$
BEGIN
  IF md5(pg_get_functiondef('stock_private.feed_display_from_production_v1(uuid,uuid,boolean)'::regprocedure))
     <> '441a6a6db01280439072356d3993f799' THEN
    RAISE EXCEPTION 'adr079_feed_display_body_drift';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION stock_private.feed_display_from_production_v1(p_production_id uuid, p_actor uuid, p_reverse boolean DEFAULT false)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pr      production_records%ROWTYPE;
  v_qty     numeric;
  v_fed     numeric;
  v_closing uuid;
  v_use     record;
BEGIN
  SELECT * INTO v_pr FROM production_records WHERE id = p_production_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO v_fed
    FROM display_movements
   WHERE reference_type = 'production_record'
     AND reference_id = p_production_id
     AND movement_type = 'production_in';

  IF p_reverse THEN
    -- ADR-079 : rendre les pièces fraîches prises en vitrine. Un comptage
    -- de CE produit, enregistré depuis, a déjà mesuré la vitrine : les rendre
    -- créerait des pièces fantômes. Un produit exclu ou laissé vide n'a pas de
    -- ligne de comptage : ses pièces reviennent.
    FOR v_use IN
      SELECT m.product_id, SUM(m.quantity) AS quantity, MIN(m.created_at) AS used_at
        FROM display_movements m
       WHERE m.reference_type = 'production_record'
         AND m.reference_id = p_production_id
         AND m.movement_type = 'production_use'
       GROUP BY m.product_id
      HAVING SUM(m.quantity) < 0
    LOOP
      IF EXISTS (SELECT 1 FROM display_day_closings c
                   JOIN display_day_closing_items i ON i.closing_id = c.id AND i.product_id = v_use.product_id
                  WHERE c.revision = 1 AND c.recorded_at >= v_use.used_at) THEN
        INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
        VALUES (
          p_actor, 'display.fresh_use_return_skipped', 'production_records', p_production_id,
          jsonb_build_object('reason', 'display_counted_since', 'production_number', v_pr.production_number),
          jsonb_build_object('product_id', v_use.product_id, 'quantity', -v_use.quantity)
        );
        CONTINUE;
      END IF;
      INSERT INTO display_movements (
        product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
      ) VALUES (
        v_use.product_id, 'production_use', -v_use.quantity,
        'Reversal of fresh pieces used by production ' || v_pr.production_number,
        'production_record', p_production_id, p_actor
      );
      INSERT INTO display_stock (product_id, quantity, updated_at)
      VALUES (v_use.product_id, -v_use.quantity, now())
      ON CONFLICT (product_id) DO UPDATE
        SET quantity = display_stock.quantity + EXCLUDED.quantity, updated_at = now();
    END LOOP;

    IF v_fed = 0 THEN
      RETURN 0;
    END IF;
    v_qty := -v_fed;
  ELSE
    IF v_fed <> 0 OR NOT EXISTS (
         SELECT 1 FROM products
          WHERE id = v_pr.product_id
            AND COALESCE(is_display_item, false)
            AND display_feed = 'production') THEN
      RETURN 0;
    END IF;
    v_qty := COALESCE(v_pr.actual_yield_qty, v_pr.quantity_produced);
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RETURN 0;
    END IF;

    -- Jour déjà compté : le comptage a mesuré la vitrine réelle, ces pièces y
    -- sont déjà (ou n'y sont plus). Le fuseau de session rend le jour métier.
    SELECT id INTO v_closing
      FROM display_day_closings
     WHERE business_day IN (current_date, COALESCE(v_pr.production_date::date, current_date))
     ORDER BY business_day DESC, revision DESC
     LIMIT 1;
    IF FOUND THEN
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
      VALUES (
        p_actor, 'display.production_feed_skipped', 'production_records', p_production_id,
        jsonb_build_object('reason', 'display_day_already_counted', 'closing_id', v_closing,
                           'production_number', v_pr.production_number),
        jsonb_build_object('product_id', v_pr.product_id, 'quantity', v_qty)
      );
      RETURN 0;
    END IF;
  END IF;

  INSERT INTO display_movements (
    product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
  ) VALUES (
    v_pr.product_id, 'production_in', v_qty,
    CASE WHEN p_reverse THEN 'Reversal of production ' ELSE 'Production ' END || v_pr.production_number,
    'production_record', p_production_id, p_actor
  );

  INSERT INTO display_stock (product_id, quantity, updated_at)
  VALUES (v_pr.product_id, v_qty, now())
  ON CONFLICT (product_id) DO UPDATE
    SET quantity = display_stock.quantity + EXCLUDED.quantity, updated_at = now();

  RETURN v_qty;
END
$function$;

CREATE FUNCTION stock_private.use_fresh_display_pieces_v1(p_production_id uuid, p_actor uuid, p_fresh_qty numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_pr      production_records%ROWTYPE;
  v_base    record;
  v_bases   int;
  v_closing uuid;
BEGIN
  IF p_fresh_qty IS NULL OR p_fresh_qty = 0 THEN
    RETURN NULL;
  END IF;
  -- NaN dépasse toute borne en numeric : le plafond l'écarte.
  IF p_fresh_qty < 0 OR p_fresh_qty > 9999999 OR p_fresh_qty <> round(p_fresh_qty, 3) THEN
    RAISE EXCEPTION 'invalid_fresh_qty' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO STRICT v_pr FROM production_records WHERE id = p_production_id;

  -- Le produit de base se lit dans la recette active. Deux bases possibles :
  -- un seul nombre ne dirait pas laquelle, on refuse.
  SELECT count(*) OVER () AS n, m.id AS product_id, m.name,
         CASE WHEN r.unit = m.unit THEN r.quantity ELSE convert_quantity(r.quantity, r.unit, m.unit) END
           * (v_pr.quantity_produced + COALESCE(v_pr.quantity_waste, 0)) AS consumed
    INTO v_base
    FROM recipes r
    JOIN products m ON m.id = r.material_id
   WHERE r.product_id = v_pr.product_id AND r.is_active AND r.deleted_at IS NULL
     AND m.deleted_at IS NULL AND COALESCE(m.is_display_item, false) AND m.display_feed = 'production'
   ORDER BY m.id LIMIT 1;
  v_bases := COALESCE(v_base.n, 0);
  IF v_bases <> 1 THEN
    RAISE EXCEPTION 'fresh_base_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF p_fresh_qty > v_base.consumed THEN
    RAISE EXCEPTION 'fresh_qty_exceeds_recipe' USING ERRCODE = 'P0001';
  END IF;

  -- Rejeu d'une ligne : une production ne sort ses pièces fraîches qu'une fois.
  IF EXISTS (SELECT 1 FROM display_movements
              WHERE reference_type = 'production_record' AND reference_id = p_production_id
                AND movement_type = 'production_use') THEN
    RETURN jsonb_build_object('product_id', v_base.product_id, 'product_name', v_base.name,
                              'quantity', p_fresh_qty, 'applied', true);
  END IF;

  SELECT id INTO v_closing FROM display_day_closings
   WHERE business_day IN (current_date, COALESCE(v_pr.production_date::date, current_date))
   ORDER BY business_day DESC, revision DESC LIMIT 1;
  IF FOUND THEN
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
    VALUES (
      p_actor, 'display.fresh_use_skipped', 'production_records', p_production_id,
      jsonb_build_object('reason', 'display_day_already_counted', 'closing_id', v_closing,
                         'production_number', v_pr.production_number),
      jsonb_build_object('product_id', v_base.product_id, 'quantity', p_fresh_qty)
    );
    RETURN jsonb_build_object('product_id', v_base.product_id, 'product_name', v_base.name,
                              'quantity', p_fresh_qty, 'applied', false);
  END IF;

  INSERT INTO display_movements (
    product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
  ) VALUES (
    v_base.product_id, 'production_use', -p_fresh_qty,
    'Fresh pieces used by production ' || v_pr.production_number,
    'production_record', p_production_id, p_actor
  );
  INSERT INTO display_stock (product_id, quantity, updated_at)
  VALUES (v_base.product_id, -p_fresh_qty, now())
  ON CONFLICT (product_id) DO UPDATE
    SET quantity = display_stock.quantity + EXCLUDED.quantity, updated_at = now();

  RETURN jsonb_build_object('product_id', v_base.product_id, 'product_name', v_base.name,
                            'quantity', p_fresh_qty, 'applied', true);
END
$function$;
REVOKE ALL ON FUNCTION stock_private.use_fresh_display_pieces_v1(uuid, uuid, numeric) FROM PUBLIC, anon, authenticated, service_role;
