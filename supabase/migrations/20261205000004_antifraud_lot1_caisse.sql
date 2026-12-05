-- Audit antifraude du 2026-12-05, lot 1 « Caisse : argent ».
--
-- Trois chemins permettaient à un caissier seul de contourner les contrôles
-- d'argent de la caisse en appelant directement une RPC :
--
--   1. Remise sans PIN. Le drapeau `p_offline_replay`, fourni par le client,
--      faisait sauter la consommation du jeton de remise (nonce émis après
--      vérification du PIN manager) dans pay_existing_order et
--      fire_counter_order. Il suffisait de citer l'identifiant d'un manager.
--      Le rejeu hors ligne n'envoie jamais de remise de commande ; il pouvait
--      porter une remise de ligne autorisée en ligne avant la coupure, sans
--      jeton. Les deux sont désormais refusés au rejeu (23514, échec définitif
--      classé par ADR-018 : un ancien intent remisé part en quarantaine, avec
--      sa trace et son alerte). L'interface ne met plus en file un envoi remisé.
--      Cela rend vrai l'énoncé FAIT de la synthèse (§ 6, ordre des prix, point
--      9 : toute remise exige un jeton à usage unique).
--
--   2. Encaissement sur la session d'un autre. pay_existing_order acceptait
--      n'importe quelle session ouverte, et n'importe quelle session fermée sous
--      le drapeau de rejeu. En ligne, la session doit maintenant être ouverte et
--      tenue par l'appelant, comme dans complete_order_with_payment. Au rejeu,
--      la session est celle de la commande (l'argent est déjà encaissé, ADR-018 :
--      on ne refuse pas) ; une session fermée ou tenue par un autre est tracée
--      par l'action `order.offline_replay_foreign_session`.
--
--   3. Prix fixé par la caisse. Sous `p_tolerate_unsellable`, fire_counter_order
--      reprenait sans contrôle le prix unitaire envoyé par la caisse, y compris
--      en ligne à l'appoint du checkout. Ce drapeau lève la garde de vendabilité
--      (ADR-022 déc. 3), pas l'autorité du prix serveur. Désormais :
--        - appoint du checkout : prix serveur ; si le serveur ne sait plus
--          pricer les options, l'encaissement n'est pas bloqué (ADR-022
--          déc. 2) : prix de base serveur, surcharges de la caisse jamais
--          négatives, événement tracé (`order.price_overridden`, source
--          `checkout_append_fallback`) ;
--        - combo dont la résolution échoue à l'appoint : rattrapage conservé
--          (`order.combo_price_tolerated`), mais jamais sous le prix de base
--          serveur du combo ;
--        - rejeu hors ligne : prix de la caisse, car la vente a été encaissée au
--          catalogue local ; un écart au prix serveur est tracé
--          (`order.price_overridden`, source `offline_fire_replay`). Le drapeau
--          de rejeu reste déclaratif : ce résidu est connu, borné à « pas de
--          remise », et visible dans la trace.
--      Écart signalé : la synthèse (§ 6, ordre des prix) décrit déjà le prix
--      serveur comme autorité unique ; le code ne le respectait pas sous ce
--      drapeau.
--
-- Fonctions remplacées (versionnement monotone, ancienne version supprimée) :
--   fire_counter_order_v13  -> fire_counter_order_v14
--   pay_existing_order_v26  -> pay_existing_order_v27 (appelle toujours
--                              stock_private.pay_existing_order_v24, inchangée)
--
-- Méthode pour fire_counter_order_v14 : corps live de la v13 lu en dev
-- (retours chariot retirés, md5 207b4fe6db28560dfa0014df37ef22fc), quatre
-- substitutions comptées (une occurrence chacune : nom, refus de remise au
-- rejeu, plancher du combo rattrapé, branche de prix des produits simples).
-- Le md5 du corps publié est contrôlé contre pg_get_functiondef après
-- application. pay_existing_order_v27 reprend le corps de la v26 (lui-même
-- issu du corps live de la v25 par 20261203000001) ; seuls diffèrent le bloc
-- de rejeu, la lecture du statut et du titulaire de session, et la trace. La v13 de la base vient de 20261203000001 : la production la
-- recevra par cette migration-là avant celle-ci.

CREATE OR REPLACE FUNCTION public.fire_counter_order_v14(p_client_uuid uuid, p_session_id uuid, p_items jsonb, p_order_id uuid DEFAULT NULL::uuid, p_table_number text DEFAULT NULL::text, p_order_type order_type DEFAULT 'take_out'::order_type, p_discount_authorized_by uuid DEFAULT NULL::uuid, p_tolerate_unsellable boolean DEFAULT false, p_source_code text DEFAULT 'P'::text, p_customer_id uuid DEFAULT NULL::uuid, p_discount_auth_id uuid DEFAULT NULL::uuid, p_offline_replay boolean DEFAULT false)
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

COMMENT ON FUNCTION public.fire_counter_order_v14(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) IS
  'Envoi en cuisine d''une commande comptoir. Lot antifraude 1 (2026-12-05) : remise refusée au rejeu hors ligne ; prix serveur ; au rejeu hors ligne, prix de la caisse avec écart tracé (order.price_overridden) ; à l''appoint du checkout, rattrapage tracé jamais sous le prix de base serveur.';

CREATE OR REPLACE FUNCTION public.pay_existing_order_v27(p_order_id uuid, p_payment jsonb DEFAULT NULL::jsonb, p_customer_id uuid DEFAULT NULL::uuid, p_loyalty_points_redeemed integer DEFAULT 0, p_idempotency_key uuid DEFAULT NULL::uuid, p_discount_amount numeric DEFAULT 0, p_discount_type text DEFAULT NULL::text, p_discount_value numeric DEFAULT NULL::numeric, p_discount_reason text DEFAULT NULL::text, p_discount_authorized_by uuid DEFAULT NULL::uuid, p_discount_auth_id uuid DEFAULT NULL::uuid, p_promotions jsonb DEFAULT '[]'::jsonb, p_payments jsonb DEFAULT NULL::jsonb, p_offline_replay boolean DEFAULT false, p_session_id uuid DEFAULT NULL::uuid, p_outstanding boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE v_order orders; v_actor uuid; v_saved pos_payment_attempt_keys; v_request jsonb; v_result jsonb;
 v_payments jsonb; v_session uuid; v_paid numeric; v_tender jsonb; v_amount numeric;
 v_session_status text; v_session_owner uuid;
BEGIN
 IF p_outstanding IS NULL OR p_offline_replay IS NULL THEN RAISE EXCEPTION 'invalid_request' USING ERRCODE='22023'; END IF;
 IF auth.uid() IS NULL OR NOT has_permission(auth.uid(),'payments.process') THEN
  RAISE EXCEPTION 'permission_denied: payments.process' USING ERRCODE='P0003'; END IF;
 SELECT id INTO v_actor FROM user_profiles WHERE auth_user_id=auth.uid() AND deleted_at IS NULL;
 IF v_actor IS NULL OR p_idempotency_key IS NULL THEN RAISE EXCEPTION 'payment_identity_required' USING ERRCODE='22023'; END IF;
 IF p_payment IS NOT NULL AND p_payments IS NOT NULL THEN RAISE EXCEPTION 'ambiguous_tenders' USING ERRCODE='22023'; END IF;
 v_payments:=COALESCE(p_payments,CASE WHEN p_payment IS NOT NULL THEN jsonb_build_array(p_payment) ELSE '[]'::jsonb END);
 IF jsonb_typeof(v_payments) IS DISTINCT FROM 'array' OR jsonb_array_length(v_payments)>5 THEN
  RAISE EXCEPTION 'invalid_tenders' USING ERRCODE='23514'; END IF;
 FOR v_tender IN SELECT * FROM jsonb_array_elements(v_payments) LOOP
  v_amount:=(v_tender->>'amount')::numeric;
  IF v_amount IS NULL OR v_amount<=0 OR v_amount::text IN ('NaN','Infinity','-Infinity') OR v_amount<>round(v_amount,2)
   OR (v_tender->>'method') IS NULL THEN RAISE EXCEPTION 'invalid_tender' USING ERRCODE='23514'; END IF;
 END LOOP;
 v_request:=jsonb_build_object('order_id',p_order_id,'payments',v_payments,'customer_id',p_customer_id,
  'points',p_loyalty_points_redeemed,'discount',p_discount_amount,'discount_type',p_discount_type,'discount_value',p_discount_value,
  'discount_reason',p_discount_reason,'authorized_by',p_discount_authorized_by,'promotions',p_promotions,
  'session_id',p_session_id,'outstanding',p_outstanding,'offline',p_offline_replay);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text,0));
 SELECT * INTO v_saved FROM pos_payment_attempt_keys WHERE key=p_idempotency_key;
 IF FOUND THEN
  IF v_saved.actor_id<>v_actor OR v_saved.order_id<>p_order_id OR v_saved.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
  RETURN v_saved.result||jsonb_build_object('idempotent_replay',true);
 END IF;
 SELECT * INTO v_order FROM orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM orders WHERE idempotency_key=p_idempotency_key AND id<>p_order_id) THEN
  RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
 IF p_offline_replay THEN
  -- Lot antifraude 1 (2026-12-05). Le rejeu encaisse sur la session de la
  -- commande, jamais sur une session choisie par l'appelant. Il ne porte jamais
  -- de remise de commande (l'interface les refuse hors ligne) : sans jeton
  -- consommé en ligne, une remise n'a pas de PIN manager derrière elle.
  IF p_session_id IS NOT NULL AND p_session_id IS DISTINCT FROM v_order.session_id THEN
   RAISE EXCEPTION 'offline_replay_session_mismatch' USING ERRCODE='23514'; END IF;
  IF COALESCE(p_discount_amount,0)<>0 OR p_discount_authorized_by IS NOT NULL OR p_discount_auth_id IS NOT NULL THEN
   RAISE EXCEPTION 'discount_unavailable_offline' USING ERRCODE='23514'; END IF;
 END IF;
 v_session:=COALESCE(p_session_id,v_order.session_id);
 IF v_session IS NULL THEN RAISE EXCEPTION 'no_open_shift' USING ERRCODE='P0001'; END IF;
 -- Le verrou partagé empêche une clôture de dépasser un encaissement en vol.
 -- En ligne, la session doit être ouverte et tenue par l'appelant, comme dans
 -- complete_order_with_payment : un écart de caisse ne tombe pas sur un autre.
 -- Au rejeu, l'argent est déjà encaissé (ADR-018) : la session de la commande
 -- est acceptée même fermée ou tenue par un autre, et l'écart est tracé.
 SELECT status::text, opened_by INTO v_session_status, v_session_owner FROM pos_sessions
  WHERE id=v_session AND (p_offline_replay OR (status='open' AND opened_by=v_actor)) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'no_open_shift' USING ERRCODE='P0001'; END IF;
 IF p_outstanding AND p_offline_replay THEN RAISE EXCEPTION 'outstanding_unavailable_offline' USING ERRCODE='23514'; END IF;
 PERFORM set_config('breakery.payment_session_id',v_session::text,true);
 IF v_order.outstanding_at IS NOT NULL THEN
  v_result:=_receive_pos_outstanding_v1(p_order_id,v_payments,p_customer_id,v_actor,p_idempotency_key,p_outstanding);
 ELSE
  v_result:=stock_private.pay_existing_order_v24(p_order_id,NULL,p_customer_id,p_loyalty_points_redeemed,p_idempotency_key,
   p_discount_amount,p_discount_type,p_discount_value,p_discount_reason,p_discount_authorized_by,p_discount_auth_id,
   p_promotions,v_payments,p_offline_replay,p_outstanding);
  SELECT COALESCE(sum(amount),0) INTO v_paid FROM order_payments WHERE order_id=p_order_id;
  v_result:=v_result||jsonb_build_object('amount_received',v_paid,'amount_paid',v_paid,'remaining_due',GREATEST((v_result->>'total')::numeric-v_paid,0));
 END IF;
 IF p_offline_replay AND (v_session_status IS DISTINCT FROM 'open' OR v_session_owner IS DISTINCT FROM v_actor) THEN
  INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
  VALUES(v_actor,'order.offline_replay_foreign_session','orders',p_order_id,
   jsonb_build_object('session_id',v_session,'session_status',v_session_status,'session_opened_by',v_session_owner,
    'idempotency_key',p_idempotency_key,'rpc_version','pay_existing_v27'));
 END IF;
 v_result:=stock_private.mask_stock_payload(v_result);
 BEGIN
  INSERT INTO pos_payment_attempt_keys(key,order_id,actor_id,request,result) VALUES(p_idempotency_key,p_order_id,v_actor,v_request,v_result);
 EXCEPTION WHEN unique_violation THEN
  SELECT * INTO STRICT v_saved FROM pos_payment_attempt_keys WHERE key=p_idempotency_key;
  IF v_saved.actor_id<>v_actor OR v_saved.order_id<>p_order_id OR v_saved.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE='22023'; END IF;
  RETURN v_saved.result||jsonb_build_object('idempotent_replay',true);
 END;
 RETURN v_result;
EXCEPTION WHEN OTHERS THEN
 IF NOT public.can_view_business_day_v2(current_date) AND SQLSTATE='P0002' AND SQLERRM ~* '(insufficient.*stock|have )' THEN
  RAISE EXCEPTION 'insufficient_stock' USING ERRCODE='P0002'; END IF;
 RAISE;
END $function$
;

COMMENT ON FUNCTION public.pay_existing_order_v27(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean) IS
  'Règlement d''une commande existante. Lot antifraude 1 (2026-12-05) : en ligne, session ouverte de l''appelant ; au rejeu hors ligne, session de la commande, aucune remise, session fermée ou d''un autre tracée (order.offline_replay_foreign_session).';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

REVOKE ALL ON FUNCTION public.fire_counter_order_v14(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_existing_order_v27(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.fire_counter_order_v14(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pay_existing_order_v27(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.fire_counter_order_v13(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.pay_existing_order_v26(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean);
