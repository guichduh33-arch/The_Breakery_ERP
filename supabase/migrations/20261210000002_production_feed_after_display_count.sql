-- Production saisie après le comptage de vitrine : stock général seulement.
--
-- Constat du 2026-12-10 (prod) : le 9 au soir, une production oubliée le matin
-- a été saisie à 18:51, après le comptage de 18:14. Le comptage avait déjà
-- remis la vitrine à la réalité (+5) ; la production y a versé +5 de nouveau.
-- La vitrine du 10 portait 5 pièces fantômes, que le comptage du 10 a dû
-- retirer en « écart » (déclaration de perte de 4 pièces qui n'en était pas une).
--
-- Règle arbitrée par Mamat le 2026-12-10 (option 1) : une production dont le
-- jour métier de saisie, ou le jour de production déclaré, a DÉJÀ un comptage
-- de vitrine ne va pas en vitrine. Elle garde tout son effet sur le stock
-- général (BO) et ses consommations. Le comptage suivant règle la vitrine.
--
-- Helper interne (schéma stock_private, EXECUTE réservé à postgres, aucun appel
-- applicatif) : remplacé en place, même signature, sans toucher ses appelants
-- (familles record_production et revert_production). Corps de départ : le
-- corps live `pg_get_functiondef`, identique sur dev et prod (md5 9d203dde…).
-- L'annulation reste symétrique : une production non versée a un total versé
-- nul, et son annulation ne retire rien de la vitrine.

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

REVOKE ALL ON FUNCTION stock_private.feed_display_from_production_v1(uuid, uuid, boolean) FROM PUBLIC;
