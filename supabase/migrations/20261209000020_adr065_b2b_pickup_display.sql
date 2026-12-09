-- ADR-065 — Le retrait d'une commande B2B déduit aussi la vitrine.
--
-- Remplace partiellement l'ADR-036 : le retrait B2B déduit le compteur vitrine
-- des produits de vitrine qu'il sort du stock général, sans jamais bloquer ; son
-- annulation rend à la vitrine ce que ce retrait en a déduit, jamais plus.
--
-- Les deux helpers sont INTERNES (préfixe `_`, EXECUTE réservé à postgres et
-- service_role, aucun appel applicatif) : ils se remplacent en place, même nom,
-- sans toucher un appelant. Corps de départ : `pg_get_functiondef` live, relevé
-- identique sur dev et sur la production V3 le 2026-12-09.
--
-- Hors champ, inchangé : la réserve Delight (jamais touchée par le B2B), le
-- contrôle bloquant du stock général, et les ventes B2B rejouées par l'import
-- historique (elles restent sans effet vitrine).

-- Garde d'empreinte du corps live : le corps relevé avant cette migration, ou
-- celui qu'elle pose (rejeu sur une base déjà migrée). Toute autre dérive arrête.
DO $guard$
DECLARE
  v_rec text; v_res text;
BEGIN
  SELECT md5(regexp_replace(replace(pg_get_functiondef(
    'public._record_sale_stock_v2(uuid,numeric,uuid,uuid,text,movement_type,text,text,boolean,text,boolean)'::regprocedure),
    E'\r', ''), '[ \t]+\n', E'\n', 'g')) INTO v_rec;
  SELECT md5(regexp_replace(replace(pg_get_functiondef(
    'public._restore_sale_stock_v1(uuid,numeric,uuid,uuid,text,movement_type,text,text,uuid)'::regprocedure),
    E'\r', ''), '[ \t]+\n', E'\n', 'g')) INTO v_res;
  IF v_rec NOT IN ('b930820548b92695e7795b56e71996f2', '198a3c9321f8a3fba94ed83ef44ed451') THEN
    RAISE EXCEPTION 'adr065: _record_sale_stock_v2 live body drifted (md5 %)', v_rec;
  END IF;
  IF v_res NOT IN ('2bb3c76975edfabfd2c0f2acd49075d2', '0a8fd3e5afc3f31bfea17904b55f75a6') THEN
    RAISE EXCEPTION 'adr065: _restore_sale_stock_v1 live body drifted (md5 %)', v_res;
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public._record_sale_stock_v2(p_product_id uuid, p_quantity numeric, p_reference_id uuid, p_created_by uuid, p_reason text, p_movement_type movement_type DEFAULT 'sale'::movement_type, p_reference_type text DEFAULT 'orders'::text, p_unit text DEFAULT NULL::text, p_allow_negative boolean DEFAULT false, p_display_source text DEFAULT 'display'::text, p_offline_replay boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_is_display   boolean;
  v_is_b2b       boolean;
  v_b2b_display  boolean := false;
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

  -- ADR-065 : un retrait B2B déduit aussi la vitrine. Une vente B2B rejouée
  -- par l'import historique garde l'ancien comportement (sans effet vitrine).
  v_b2b_display := COALESCE(v_is_display, false) AND v_is_b2b
    AND NOT EXISTS (SELECT 1 FROM public.historical_import_documents
                     WHERE entity_id = p_reference_id);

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
  ELSIF v_b2b_display THEN
    -- ADR-065 décision 2 : jamais bloquant. Une ligne vitrine absente se crée
    -- à zéro, et le compteur peut passer sous zéro.
    INSERT INTO display_stock (product_id, quantity) VALUES (p_product_id, 0)
      ON CONFLICT (product_id) DO NOTHING;
    INSERT INTO display_movements (
      product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
    ) VALUES (
      p_product_id, p_movement_type::text::display_movement_type, -p_quantity, p_reason, 'order', p_reference_id, p_created_by
    );
    UPDATE display_stock
      SET quantity = quantity - p_quantity, updated_at = now()
      WHERE product_id = p_product_id;
  END IF;
END;
$function$;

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

  IF v_is_display AND v_is_b2b THEN
    -- ADR-065 décision 3 : rendre ce que le retrait de CETTE commande a déduit
    -- de la vitrine et pas encore rendu, jamais plus. Une commande retirée avant
    -- l'ADR-065 n'a aucun mouvement de vitrine : rien ne revient.
    v_order_ref := COALESCE(p_display_reference_id, p_reference_id);
    SELECT -COALESCE(SUM(quantity), 0) INTO v_outstanding
      FROM display_movements
     WHERE product_id = p_product_id
       AND reference_type = 'order'
       AND reference_id = v_order_ref;
    v_back := LEAST(p_quantity, GREATEST(COALESCE(v_outstanding, 0), 0));
    IF v_back > 0 THEN
      INSERT INTO display_movements (
        product_id, movement_type, quantity, reason, reference_type, reference_id, created_by
      ) VALUES (
        p_product_id, 'adjustment', v_back, p_reason, 'order', v_order_ref, p_created_by
      );
      UPDATE display_stock
        SET quantity = quantity + v_back, updated_at = now()
        WHERE product_id = p_product_id;
    END IF;
  ELSIF v_is_display AND NOT v_is_b2b THEN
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
          SELECT id INTO v_reserve_id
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

-- Droits inchangés : helpers internes, jamais appelables par un rôle d'API.
REVOKE EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid,numeric,uuid,uuid,text,movement_type,text,text,boolean,text,boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._record_sale_stock_v2(uuid,numeric,uuid,uuid,text,movement_type,text,text,boolean,text,boolean) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._restore_sale_stock_v1(uuid,numeric,uuid,uuid,text,movement_type,text,text,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._restore_sale_stock_v1(uuid,numeric,uuid,uuid,text,movement_type,text,text,uuid) FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
