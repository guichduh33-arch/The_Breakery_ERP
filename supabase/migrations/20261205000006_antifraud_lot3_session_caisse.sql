-- Lot antifraude 3 (audit du 2026-12-05) : la session de la caisse.
--
-- 1. fire_counter_order_v14 ne contrôlait ni le statut ni le titulaire de la
--    session passée : un caissier pouvait créer une commande impayée sur la
--    session d'un collègue (sa clôture échouait alors) ou sur une session close.
--    v15 : en ligne, session ouverte de l'appelant (règle de
--    pay_existing_order_v27). Au rejeu hors ligne, la session déclarée reste
--    acceptée (ADR-018) et l'écart est tracé (order.offline_replay_foreign_session).
--    Corps v14 = fichier 20261205000004 (md5 du corps vérifié contre le live) ;
--    seules les trois insertions marquées « Lot antifraude 3 » changent.
-- 2. hold_fired_order_v5 et pickup_tablet_order_v2 acceptaient n'importe quelle
--    session ouverte. v6 / v3 : la session ouverte de l'appelant. Corps live,
--    seule la condition de session change.
-- 3. discard_held_order_v3 supprimait en dur une commande en attente et n'a plus
--    d'appelant (ADR-022 : on ne met plus en attente qu'une commande envoyée,
--    dont les lignes sont verrouillées). Retirée aux rôles applicatifs.
-- 4. defer_pos_order_v1 et settle_pos_outstanding_v1 : anciennes versions
--    money-path sans appelant (dépôt, fonctions live, paquet caisse installé
--    bda02a30). Retirées.

CREATE OR REPLACE FUNCTION public.fire_counter_order_v15(p_client_uuid uuid, p_session_id uuid, p_items jsonb, p_order_id uuid DEFAULT NULL::uuid, p_table_number text DEFAULT NULL::text, p_order_type order_type DEFAULT 'take_out'::order_type, p_discount_authorized_by uuid DEFAULT NULL::uuid, p_tolerate_unsellable boolean DEFAULT false, p_source_code text DEFAULT 'P'::text, p_customer_id uuid DEFAULT NULL::uuid, p_discount_auth_id uuid DEFAULT NULL::uuid, p_offline_replay boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id            UUID := auth.uid();
  v_existing_order_id  UUID;
  v_order_id           UUID := p_order_id;
  v_order_number       TEXT;
  v_seq_number         INTEGER;
  v_item               JSONB;
  v_comp               JSONB;
  v_product_id         UUID;
  v_product_type       TEXT;
  v_quantity           DECIMAL(10,3);
  v_unit_price         DECIMAL(12,2);
  v_modifiers          JSONB;
  v_modifiers_per_unit DECIMAL(12,2);
  v_comp_mod_adj       DECIMAL(12,2);
  v_line_gross         DECIMAL(12,2);
  v_line_discount      DECIMAL(12,2);
  v_line_total         DECIMAL(12,2);
  v_dispatch_station   TEXT;
  v_dispatch_stations  TEXT[];
  v_authorizer_uid     UUID;
  v_actor_profile      UUID;
  v_session_status     TEXT;
  v_session_owner      UUID;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF p_client_uuid IS NULL THEN
    RAISE EXCEPTION 'client_uuid required' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('counter-fire:' || p_client_uuid::text, 0));

  SELECT order_id INTO v_existing_order_id
    FROM counter_fire_idempotency_keys WHERE client_uuid = p_client_uuid;
  IF v_existing_order_id IS NOT NULL THEN
    SELECT jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'idempotent_replay', true)
      INTO STRICT v_item FROM orders o WHERE o.id = v_existing_order_id;
    RETURN v_item || public._pos_order_snapshot_data_v1(v_existing_order_id);
  END IF;

  -- Numérotation par origine : validé après le replay d'idempotence.
  IF p_source_code IS NULL OR p_source_code !~ '^(P|T[0-9]+|BO)$' THEN
    RAISE EXCEPTION 'Invalid source code: %', p_source_code USING ERRCODE = 'check_violation';
  END IF;

  IF NOT has_permission(v_user_id, 'pos.sale.create') THEN
    RAISE EXCEPTION 'Permission denied: pos.sale.create' USING ERRCODE = 'P0003';
  END IF;
  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Fire must contain at least one item' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) item
      WHERE COALESCE((item->>'is_promo_gift')::boolean, false)) THEN
    RAISE EXCEPTION 'promo_gifts_acquired_at_payment: send only ordered items before payment'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_session_id IS NULL THEN
    RAISE EXCEPTION 'session_id required for counter orders' USING ERRCODE = 'check_violation';
  END IF;
  -- Lot antifraude 3 (2026-12-05) : en ligne, la commande naît sur la session
  -- ouverte de l'appelant, comme l'encaissement (pay_existing_order_v27). Au
  -- rejeu hors ligne, la vente a déjà eu lieu (ADR-018) : la session déclarée est
  -- acceptée même close ou tenue par un autre, et l'écart est tracé plus bas.
  SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
  SELECT status::text, opened_by INTO v_session_status, v_session_owner FROM pos_sessions
   WHERE id = p_session_id AND (p_offline_replay OR (status = 'open' AND opened_by = v_actor_profile)) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_open_shift' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) it
    WHERE COALESCE((it->>'discount_amount')::DECIMAL(12,2), 0) > 0
  ) THEN
    IF p_discount_authorized_by IS NULL THEN
      RAISE EXCEPTION 'Discount requires an authorizing manager' USING ERRCODE = 'check_violation';
    END IF;
    SELECT up.auth_user_id INTO v_authorizer_uid
      FROM user_profiles up
      WHERE up.id = p_discount_authorized_by AND up.deleted_at IS NULL;
    IF v_authorizer_uid IS NULL THEN
      RAISE EXCEPTION 'Discount authorizer not found' USING ERRCODE = 'P0003';
    END IF;
    IF NOT has_permission(v_authorizer_uid, 'sales.discount') THEN
      RAISE EXCEPTION 'Authorizer lacks permission: sales.discount' USING ERRCODE = 'P0003';
    END IF;
  END IF;

  IF p_offline_replay AND NOT p_tolerate_unsellable THEN
    RAISE EXCEPTION 'Offline replay requires explicit tolerance' USING ERRCODE = 'check_violation';
  END IF;

  -- Lot antifraude 1 (2026-12-05) : toute remise exige un jeton à usage unique,
  -- émis en ligne après vérification du PIN manager. Un rejeu hors ligne ne peut
  -- pas le prouver : il refuse toute remise de ligne. L'interface ne met plus en
  -- file un envoi remisé hors ligne ; un ancien intent remisé part en quarantaine.
  IF p_offline_replay AND (p_discount_authorized_by IS NOT NULL OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_items) i
      WHERE COALESCE((i->>'discount_amount')::numeric, 0) <> 0)) THEN
    RAISE EXCEPTION 'discount_unavailable_offline' USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) i WHERE COALESCE((i->>'discount_amount')::numeric, 0) > 0)
     AND NOT p_offline_replay THEN
    UPDATE discount_authorizations SET consumed_at = now()
      WHERE id = p_discount_auth_id AND scope = 'discount'
        AND manager_profile_id = p_discount_authorized_by
        AND consumed_at IS NULL AND expires_at > now();
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid manager PIN for discount authorization' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_order_id IS NULL THEN
    -- Fiche02-D2.5 (1) : table obligatoire à la CRÉATION d'une commande dine-in.
    -- L'UI POS garde en amont (useDineInTableGuard) ; ceci est le filet serveur.
    IF p_order_type = 'dine_in' AND (p_table_number IS NULL OR btrim(p_table_number) = '') THEN
      RAISE EXCEPTION 'table_required_for_dine_in' USING ERRCODE = 'P0011';
    END IF;

    INSERT INTO order_sequences (date, last_number)
      VALUES (CURRENT_DATE, 1)
      ON CONFLICT (date) DO UPDATE SET last_number = order_sequences.last_number + 1
      RETURNING last_number INTO v_seq_number;
    -- Numérotation par origine : <code><DDMMYYYY><NNN>, séquence quotidienne
    -- partagée entre toutes les portes.
    v_order_number := p_source_code || to_char(CURRENT_DATE, 'DDMMYYYY') || LPAD(v_seq_number::TEXT, 3, '0');

    INSERT INTO orders (
      order_number, order_type, status, created_via, session_id,
      table_number, sent_to_kitchen_at, subtotal, tax_amount, total, customer_id
    ) VALUES (
      v_order_number, p_order_type, 'pending_payment', 'pos', p_session_id,
      p_table_number, now(), 0, 0, 0, p_customer_id
    ) RETURNING id INTO v_order_id;
  ELSE
    SELECT o.order_number INTO v_order_number
      FROM orders o
      WHERE o.id = p_order_id AND o.session_id = p_session_id
        AND ((o.created_via = 'pos' AND o.status = 'pending_payment')
          OR (o.created_via = 'tablet' AND o.status = 'pending_payment'))
      FOR UPDATE;
    IF v_order_number IS NULL THEN
      RAISE EXCEPTION 'Order not found or not appendable' USING ERRCODE = 'P0002';
    END IF;
  END IF;

  IF p_offline_replay AND (v_session_status IS DISTINCT FROM 'open' OR v_session_owner IS DISTINCT FROM v_actor_profile) THEN
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_actor_profile, 'order.offline_replay_foreign_session', 'orders', v_order_id,
      jsonb_build_object('session_id', p_session_id, 'session_status', v_session_status, 'session_opened_by', v_session_owner,
        'client_uuid', p_client_uuid, 'rpc_version', 'fire_counter_order_v15'));
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id    := (v_item->>'product_id')::UUID;
    v_quantity      := (v_item->>'quantity')::DECIMAL;
    v_unit_price    := (v_item->>'unit_price')::DECIMAL;
    v_modifiers     := COALESCE(v_item->'modifiers', '[]'::jsonb);

    -- L'existence reste verifiee INCONDITIONNELLEMENT : l'INSERT ci-dessous lit
    -- `FROM products WHERE id = v_product_id` et insererait zero ligne en silence.
    -- v8 : product_type lu au passage (TEXT NOT NULL sous CHECK finished|combo),
    -- la branche prix combo en a besoin avant l'INSERT.
    SELECT p.product_type INTO v_product_type FROM products p WHERE p.id = v_product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % not found', v_product_id USING ERRCODE = 'P0002';
    END IF;

    -- ADR-022 dec. 1 : meme regle de vendabilite que le money-path, sur la ligne
    -- comme sur chaque composant de combo (ADR-012 dec. 1). Dec. 3 : sautee
    -- uniquement sur rejeu hors-ligne ou appoint de checkout, ou le refus
    -- arriverait trop tard.
    IF NOT p_tolerate_unsellable THEN
      PERFORM _assert_product_sellable_v1(v_product_id, false);
      FOR v_comp IN
        SELECT * FROM jsonb_array_elements(COALESCE(v_item->'combo_components', '[]'::jsonb))
      LOOP
        PERFORM _assert_product_sellable_v1((v_comp->>'product_id')::UUID, true);
      END LOOP;
    END IF;

    -- v8 — un combo est price serveur (ADR-017, meme resolveur que le
    -- money-path et que la tablette). Sous p_tolerate_unsellable (rejeu
    -- hors-ligne / appoint du checkout, ADR-022 dec. 3) un echec de resolution
    -- est rattrape : la ligne est facturee ce que la caisse a facture (prix
    -- client + surcharges de ligne + ajustements des modificateurs de
    -- composants), evenement trace. En ligne, l'exception remonte telle quelle.
    IF v_product_type = 'combo' THEN
      BEGIN
        v_unit_price := _resolve_combo_price_v1(v_product_id, COALESCE(v_item->'combo_components', '[]'::jsonb));
      EXCEPTION
        WHEN check_violation OR SQLSTATE 'P0002' THEN
          IF NOT p_tolerate_unsellable THEN
            RAISE;
          END IF;
          SELECT COALESCE(SUM(COALESCE((m->>'price_adjustment')::DECIMAL(12,2), 0)), 0)
            INTO v_modifiers_per_unit FROM jsonb_array_elements(v_modifiers) m;
          SELECT COALESCE(SUM(COALESCE((cm->>'price_adjustment')::DECIMAL(12,2), 0)), 0)
            INTO v_comp_mod_adj
            FROM jsonb_array_elements(COALESCE(v_item->'combo_components', '[]'::jsonb)) c
            CROSS JOIN LATERAL jsonb_array_elements(
              CASE WHEN jsonb_typeof(c->'modifiers') = 'array' THEN c->'modifiers' ELSE '[]'::jsonb END) cm;
          -- Lot antifraude 1 (2026-12-05) : hors rejeu, un combo rattrapé ne
          -- descend jamais sous son prix de base serveur (un composant invalide
          -- envoyé exprès ne fixe plus le prix).
          IF NOT p_offline_replay THEN
            v_comp_mod_adj := v_comp_mod_adj + GREATEST(0,
              (SELECT COALESCE(combo_base_price, retail_price) FROM products WHERE id = v_product_id)
              - (v_unit_price + v_modifiers_per_unit + v_comp_mod_adj));
          END IF;
          SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
          INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
            VALUES (v_actor_profile, 'order.combo_price_tolerated', 'orders', v_order_id,
                    jsonb_build_object('rpc_version', 'fire_v10',
                                       'product_id', v_product_id,
                                       'client_uuid', p_client_uuid,
                                       'client_unit_price', v_unit_price,
                                       'tolerated_unit_price', v_unit_price + v_modifiers_per_unit + v_comp_mod_adj,
                                       'sqlstate', SQLSTATE,
                                       'reason', SQLERRM));
          v_unit_price := v_unit_price + v_modifiers_per_unit + v_comp_mod_adj;
      END;
      -- Miroir de _resolve_line_price_v2 (p_combo) : libelles conserves,
      -- ajustement force a 0 — les surcharges sont deja dans le prix resolu.
      SELECT COALESCE(jsonb_agg(m || jsonb_build_object('price_adjustment', 0)), '[]'::jsonb)
        INTO v_modifiers FROM jsonb_array_elements(v_modifiers) m;
      v_modifiers_per_unit := 0;
    ELSE
      IF p_tolerate_unsellable AND p_offline_replay THEN
        -- Lot antifraude 1 (2026-12-05) : seul le rejeu hors ligne garde le prix
        -- de la caisse, car la vente a été encaissée au catalogue local. Un écart
        -- au prix serveur est tracé. Partout ailleurs, l'appoint du checkout
        -- compris, le serveur fixe le prix (synthèse § 6, ordre des prix).
        SELECT COALESCE(SUM((m->>'price_adjustment')::numeric), 0)
          INTO v_modifiers_per_unit FROM jsonb_array_elements(v_modifiers) m;
        DECLARE
          v_server_unit DECIMAL(12,2);
        BEGIN
          SELECT r.unit_price + r.modifiers_total INTO v_server_unit
            FROM _resolve_line_price_v2(v_product_id, v_quantity, v_modifiers,
              COALESCE(p_customer_id, (SELECT customer_id FROM orders WHERE id = v_order_id)), false, false) r;
          IF v_server_unit IS DISTINCT FROM v_unit_price + v_modifiers_per_unit THEN
            SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
            INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
              VALUES (v_actor_profile, 'order.price_overridden', 'orders', v_order_id,
                      jsonb_build_object('source', 'offline_fire_replay', 'rpc_version', 'fire_v14',
                                         'product_id', v_product_id, 'client_uuid', p_client_uuid,
                                         'client_unit_price', v_unit_price + v_modifiers_per_unit,
                                         'server_unit_price', v_server_unit));
          END IF;
        EXCEPTION WHEN check_violation OR SQLSTATE 'P0002' THEN
          SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
          INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
            VALUES (v_actor_profile, 'order.price_overridden', 'orders', v_order_id,
                    jsonb_build_object('source', 'offline_fire_replay', 'rpc_version', 'fire_v14',
                                       'product_id', v_product_id, 'client_uuid', p_client_uuid,
                                       'client_unit_price', v_unit_price + v_modifiers_per_unit,
                                       'server_unit_price', NULL, 'reason', SQLERRM));
        END;
      ELSIF p_tolerate_unsellable THEN
        -- Appoint du checkout : prix serveur. ADR-022 déc. 2 : l'appoint ne
        -- coince jamais la caisse ; si le serveur ne sait plus pricer les options
        -- (option désactivée entre saisie et encaissement), le prix de base reste
        -- celui du serveur, les surcharges viennent de la caisse sans pouvoir
        -- être négatives, et l'événement est tracé.
        BEGIN
          SELECT r.unit_price, r.modifiers_total, r.modifiers_resolved
            INTO v_unit_price, v_modifiers_per_unit, v_modifiers
            FROM _resolve_line_price_v2(v_product_id, v_quantity, v_modifiers,
              COALESCE(p_customer_id, (SELECT customer_id FROM orders WHERE id = v_order_id)), false, false) r;
        EXCEPTION WHEN check_violation OR SQLSTATE 'P0002' THEN
          SELECT GREATEST(COALESCE(SUM((m->>'price_adjustment')::numeric), 0), 0)
            INTO v_modifiers_per_unit FROM jsonb_array_elements(v_modifiers) m;
          SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
          INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
            VALUES (v_actor_profile, 'order.price_overridden', 'orders', v_order_id,
                    jsonb_build_object('source', 'checkout_append_fallback', 'rpc_version', 'fire_v14',
                                       'product_id', v_product_id, 'client_uuid', p_client_uuid,
                                       'client_unit_price', v_unit_price + v_modifiers_per_unit,
                                       'server_unit_price', NULL, 'reason', SQLERRM));
          v_unit_price := _resolve_b2b_line_price_v1(
            COALESCE(p_customer_id, (SELECT customer_id FROM orders WHERE id = v_order_id)), v_product_id);
        END;
      ELSE
        SELECT r.unit_price, r.modifiers_total, r.modifiers_resolved
          INTO v_unit_price, v_modifiers_per_unit, v_modifiers
          FROM _resolve_line_price_v2(v_product_id, v_quantity, v_modifiers,
            COALESCE(p_customer_id, (SELECT customer_id FROM orders WHERE id = v_order_id)), false, false) r;
      END IF;
    END IF;

    v_line_gross := round_idr((v_unit_price + v_modifiers_per_unit) * v_quantity);
    v_line_discount := LEAST(
      GREATEST(COALESCE((v_item->>'discount_amount')::DECIMAL(12,2), 0), 0),
      v_line_gross
    );
    v_line_total := v_line_gross - v_line_discount;

    -- Spec B-1 Ph2 — résolution multi-station (override produit > catégorie).
    v_dispatch_stations := _resolve_dispatch_stations_v1(v_product_id);
    v_dispatch_station  := v_dispatch_stations[1];  -- legacy single = 1er élément (NULL si vide)

    INSERT INTO order_items (
      client_line_id, order_id, product_id, name_snapshot, unit_price, quantity, line_total,
      modifiers, modifiers_total, dispatch_station, dispatch_stations, combo_components,
      discount_amount, is_locked, kitchen_status, sent_to_kitchen_at,
      modifier_ingredients_deducted
    )
    SELECT
      NULLIF(v_item->>'client_line_id', ''), v_order_id, p.id, p.name, v_unit_price, v_quantity, v_line_total,
      v_modifiers, round_idr(v_modifiers_per_unit * v_quantity), v_dispatch_station, v_dispatch_stations,
      CASE WHEN p.product_type = 'combo'
           THEN COALESCE(v_item->'combo_components', '[]'::jsonb)
           ELSE NULL END,
      v_line_discount, true, 'pending', now(),
      -- Phase 2: persist the resolved modifier-ingredient snapshot (no deduction
      -- at fire; pay_existing_order deducts from this exact set, once).
      CASE WHEN p.product_type <> 'combo'
           THEN NULLIF(_resolve_modifier_ingredients_v1(p.id, v_modifiers, v_quantity), '[]'::jsonb)
           ELSE NULLIF(_resolve_combo_modifier_ingredients_v1(v_item->'combo_components', v_quantity), '[]'::jsonb) END
    FROM products p WHERE p.id = v_product_id;
  END LOOP;

  -- Fiche02-D2.5 (2) : fire sur commande EXISTANTE = « adding order » — trace DB.
  IF p_order_id IS NOT NULL THEN
    SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
      VALUES (v_actor_profile, 'order.fire_appended', 'orders', v_order_id,
              jsonb_build_object('order_number', v_order_number,
                                 'items_count', jsonb_array_length(p_items),
                                 'table_number', (SELECT o.table_number FROM orders o WHERE o.id = v_order_id),
                                 'rpc_version', 'fire_v10'));
  END IF;

  -- ADR-022 dec. 3 : la tolerance est un evenement, jamais un defaut. Elle se
  -- relit dans audit_logs, comme le p_offline_replay de pay_existing_order.
  IF p_tolerate_unsellable THEN
    SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
      VALUES (v_actor_profile, 'order.sellability_tolerated', 'orders', v_order_id,
              jsonb_build_object('rpc_version', 'fire_v10',
                                 'tolerate_unsellable', true,
                                 'items_count', jsonb_array_length(p_items),
                                 'client_uuid', p_client_uuid));
  END IF;

  IF p_discount_authorized_by IS NOT NULL THEN
    SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
      VALUES (v_actor_profile, 'order.discount_applied', 'orders', v_order_id,
              jsonb_build_object('authorized_by', p_discount_authorized_by,
                                 'source', 'fire_counter_append', 'rpc_version', 'fire_v10'));
  END IF;

  BEGIN
    INSERT INTO counter_fire_idempotency_keys (client_uuid, order_id)
      VALUES (p_client_uuid, v_order_id);
  EXCEPTION WHEN unique_violation THEN
    SELECT order_id INTO v_existing_order_id
      FROM counter_fire_idempotency_keys WHERE client_uuid = p_client_uuid;
    SELECT jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'idempotent_replay', true)
      INTO STRICT v_item FROM orders o WHERE o.id = v_existing_order_id;
    RETURN v_item || public._pos_order_snapshot_data_v1(v_existing_order_id);
  END;

  IF p_discount_auth_id IS NOT NULL THEN
    UPDATE discount_authorizations SET consumed_order_id = v_order_id
      WHERE id = p_discount_auth_id AND consumed_at IS NOT NULL;
  END IF;
  IF p_offline_replay THEN
    SELECT id INTO v_actor_profile FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
    INSERT INTO audit_logs(actor_id, action, entity_type, entity_id, metadata)
      VALUES(v_actor_profile, 'order.offline_fire_replayed', 'orders', v_order_id,
        jsonb_build_object('client_uuid', p_client_uuid, 'legacy_discount', p_discount_authorized_by IS NOT NULL));
  END IF;
  RETURN public._pos_order_snapshot_data_v1(v_order_id) || jsonb_build_object('idempotent_replay', false);
END $function$
;

CREATE OR REPLACE FUNCTION public.hold_fired_order_v6(p_order_id uuid, p_session_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(v_uid, 'pos.sale.create') THEN
    RAISE EXCEPTION 'Permission denied: pos.sale.create' USING ERRCODE = 'P0003';
  END IF;

  -- Lot antifraude 3 (2026-12-05) : la session ouverte de l'appelant, pas une autre.
  IF p_session_id IS NULL OR NOT EXISTS(SELECT 1 FROM pos_sessions WHERE id=p_session_id AND status='open'
      AND opened_by=_current_profile_id()) THEN
    RAISE EXCEPTION 'no_open_shift' USING ERRCODE='P0001'; END IF;
  UPDATE orders
     SET is_held = true
   WHERE id = p_order_id
     AND ((status = 'pending_payment' AND created_via = 'pos')
       OR (status = 'pending_payment' AND created_via = 'tablet'
         AND session_id IS NOT NULL AND sent_to_kitchen_at IS NOT NULL));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'fired_order_not_found_or_not_holdable' USING ERRCODE = 'P0002';
  END IF;

  -- Le montant affiche dans la liste des commandes en attente vient du
  -- depositaire unique : il exclut les lignes annulees et applique le split PB1.
  IF NOT EXISTS(SELECT 1 FROM orders WHERE id=p_order_id AND outstanding_at IS NOT NULL) THEN
    PERFORM _recalc_order_totals(p_order_id);
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (_current_profile_id(), 'order.held', 'orders', p_order_id, '{}'::jsonb);
END $function$;

CREATE OR REPLACE FUNCTION public.pickup_tablet_order_v3(p_order_id uuid, p_session_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(v_uid, 'payments.process') THEN
    RAISE EXCEPTION 'Permission denied: payments.process' USING ERRCODE = 'P0003';
  END IF;

  -- Verrou partagé : une clôture ne passe pas devant une reprise en vol.
  -- Lot antifraude 3 (2026-12-05) : la session ouverte de l'appelant seulement.
  PERFORM id FROM pos_sessions WHERE id = p_session_id AND status = 'open'
     AND opened_by = _current_profile_id() FOR SHARE;
  IF p_session_id IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'no_open_shift' USING ERRCODE = 'P0001';
  END IF;

  -- La session vide est le verrou « pas encore reprise ». Le statut ne change pas.
  UPDATE orders
     SET session_id = p_session_id,
         updated_at = now()
   WHERE id = p_order_id
     AND status = 'pending_payment'
     AND created_via = 'tablet'
     AND session_id IS NULL
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Order already picked up or not pending_payment' USING ERRCODE = 'P0012';
  END IF;

  RETURN v_row;
END $function$;

COMMENT ON FUNCTION public.fire_counter_order_v15(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) IS
  'Envoi en cuisine d''une commande comptoir. Lot antifraude 1 (2026-12-05) : remise refusée au rejeu hors ligne ; prix serveur ; au rejeu, prix de la caisse avec écart tracé (order.price_overridden). Lot antifraude 3 : en ligne, session ouverte de l''appelant ; au rejeu, session close ou d''un autre tracée (order.offline_replay_foreign_session).';
COMMENT ON FUNCTION public.hold_fired_order_v6(uuid, uuid) IS
  'Remet en attente une commande envoyée. Lot antifraude 3 (2026-12-05) : session ouverte de l''appelant.';
COMMENT ON FUNCTION public.pickup_tablet_order_v3(uuid, uuid) IS
  'Binds a waiting tablet order (pending_payment, no session) to the caller''s open shift. The status stays pending_payment. Already picked up -> P0012.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

REVOKE ALL ON FUNCTION public.fire_counter_order_v15(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hold_fired_order_v6(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pickup_tablet_order_v3(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fire_counter_order_v15(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.hold_fired_order_v6(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pickup_tablet_order_v3(uuid, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.fire_counter_order_v14(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.hold_fired_order_v5(uuid, uuid);
DROP FUNCTION IF EXISTS public.pickup_tablet_order_v2(uuid, uuid);

REVOKE EXECUTE ON FUNCTION public.discard_held_order_v3(uuid, text) FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.discard_held_order_v3(uuid, text) IS
  'Retirée aux rôles applicatifs (lot antifraude 3, 2026-12-05) : suppression en dur d''une commande, sans appelant depuis ADR-022.';

DROP FUNCTION IF EXISTS public.defer_pos_order_v1(uuid, uuid, uuid, uuid, integer, numeric, text, numeric, text, uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.settle_pos_outstanding_v1(uuid, payment_method, numeric, uuid, uuid);
