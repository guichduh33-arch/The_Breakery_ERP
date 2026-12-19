-- ADR-076 — La caisse ajoute des extras à un article déjà envoyé en cuisine.
--
-- add_order_item_extras_v2 = corps live de v1 (pg_get_functiondef, dev et prod
-- identiques hors commentaires le 2026-12-19) + un paramètre p_session_id :
--   * sans session : chemin tablette de l'ADR-074, inchangé (commande tablette
--     non payée, pending_payment ou draft) ;
--   * avec session : chemin caisse, même garde que l'ajout d'articles de
--     fire_counter_order : session ouverte tenue par l'appelant, commande
--     pending_payment de cette session, née à la caisse ou reprise d'une tablette.
-- La trace d'audit porte l'origine de l'ajout (tablet / pos).
--
-- v1 n'est PAS supprimée ici : les tablettes installées (APK 1.29) l'appellent.
-- Elle tombera dans une migration suivante, une fois les tablettes passées à v2.

CREATE FUNCTION public.add_order_item_extras_v2(
  p_idempotency_key uuid,
  p_order_id uuid,
  p_extras jsonb,
  p_session_id uuid DEFAULT NULL
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id       uuid;
  v_actor_profile uuid;
  v_existing      public.order_item_extras_idempotency_keys%ROWTYPE;
  v_order         record;
  v_entry         jsonb;
  v_mod           jsonb;
  v_item          record;
  v_item_id       uuid;
  v_clean         jsonb;
  v_resolved      jsonb;
  v_group_type    text;
  v_merged        jsonb;
  v_per_unit      numeric;
  v_ingredients   jsonb;
  v_lines         jsonb := '[]'::jsonb;
  v_seen          uuid[] := ARRAY[]::uuid[];
  v_result        jsonb;
  v_source        text := CASE WHEN p_session_id IS NULL THEN 'tablet' ELSE 'pos' END;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF p_idempotency_key IS NULL OR p_order_id IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_and_order_required' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT has_permission(v_user_id, 'sales.create') THEN
    RAISE EXCEPTION 'Permission denied: sales.create' USING ERRCODE = 'P0003';
  END IF;
  SELECT id INTO v_actor_profile
    FROM user_profiles WHERE auth_user_id = v_user_id AND deleted_at IS NULL;
  IF v_actor_profile IS NULL THEN
    RAISE EXCEPTION 'caller_profile_not_found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order-extras:' || p_idempotency_key::text, 0));
  SELECT * INTO v_existing
    FROM order_item_extras_idempotency_keys WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.order_id <> p_order_id THEN
      RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'check_violation';
    END IF;
    RETURN v_existing.result;
  END IF;

  IF p_extras IS NULL OR jsonb_typeof(p_extras) <> 'array'
     OR jsonb_array_length(p_extras) = 0 OR jsonb_array_length(p_extras) > 50 THEN
    RAISE EXCEPTION 'extras_required' USING ERRCODE = 'check_violation';
  END IF;

  IF p_session_id IS NULL THEN
    -- ADR-074 — tablette : même garde que l'ajout d'articles
    -- (create_tablet_order). Une facture en compte est scellée.
    SELECT o.id, o.customer_id, o.outstanding_at INTO v_order
      FROM orders o
      WHERE o.id = p_order_id
        AND o.created_via = 'tablet'
        AND o.status IN ('pending_payment', 'draft')
      FOR UPDATE;
  ELSE
    -- ADR-076 — caisse : même garde que l'ajout d'articles de
    -- fire_counter_order (lot antifraude 3) : session ouverte de l'appelant.
    PERFORM 1 FROM pos_sessions
      WHERE id = p_session_id AND status = 'open' AND opened_by = v_actor_profile
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no_open_shift' USING ERRCODE = 'P0001';
    END IF;
    SELECT o.id, o.customer_id, o.outstanding_at INTO v_order
      FROM orders o
      WHERE o.id = p_order_id
        AND o.session_id = p_session_id
        AND o.created_via IN ('pos', 'tablet')
        AND o.status = 'pending_payment'
      FOR UPDATE;
  END IF;
  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found or not appendable' USING ERRCODE = 'P0002';
  END IF;
  IF v_order.outstanding_at IS NOT NULL THEN
    RAISE EXCEPTION 'outstanding_invoice_sealed' USING ERRCODE = '23514';
  END IF;

  FOR v_entry IN SELECT * FROM jsonb_array_elements(p_extras) LOOP
    v_item_id := NULLIF(v_entry->>'order_item_id', '')::uuid;
    IF v_item_id IS NULL OR v_item_id = ANY (v_seen) THEN
      RAISE EXCEPTION 'order_item_required_once' USING ERRCODE = 'check_violation';
    END IF;
    v_seen := v_seen || v_item_id;

    SELECT oi.id, oi.product_id, oi.quantity, oi.unit_price, oi.modifiers,
           oi.modifier_ingredients_deducted, oi.name_snapshot,
           oi.is_cancelled, oi.is_promo_gift, oi.discount_amount, p.product_type
      INTO v_item
      FROM order_items oi
      JOIN products p ON p.id = oi.product_id
      WHERE oi.id = v_item_id AND oi.order_id = p_order_id
      FOR UPDATE OF oi;
    IF v_item.id IS NULL THEN
      RAISE EXCEPTION 'order_item_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF v_item.is_cancelled OR v_item.is_promo_gift OR v_item.discount_amount <> 0
       OR v_item.product_type = 'combo' THEN
      RAISE EXCEPTION 'order_item_not_extendable' USING ERRCODE = 'check_violation';
    END IF;

    IF jsonb_typeof(v_entry->'modifiers') IS DISTINCT FROM 'array'
       OR jsonb_array_length(v_entry->'modifiers') = 0
       OR jsonb_array_length(v_entry->'modifiers') > 20 THEN
      RAISE EXCEPTION 'extras_modifiers_required' USING ERRCODE = 'check_violation';
    END IF;

    -- Seuls libellé et groupe viennent du client ; le prix est relu serveur.
    v_clean := '[]'::jsonb;
    FOR v_mod IN SELECT * FROM jsonb_array_elements(v_entry->'modifiers') LOOP
      -- Même priorité que _resolve_line_price_v2 : produit, puis catégorie.
      SELECT pm.group_type INTO v_group_type
        FROM product_modifiers pm
        WHERE pm.group_name = v_mod->>'group_name'
          AND pm.option_label = v_mod->>'option_label'
          AND pm.is_active AND pm.deleted_at IS NULL
          AND (pm.product_id = v_item.product_id
               OR pm.category_id = (SELECT category_id FROM products WHERE id = v_item.product_id))
        ORDER BY (pm.product_id IS NOT NULL) DESC
        LIMIT 1;
      IF v_group_type IS DISTINCT FROM 'multi_select' THEN
        RAISE EXCEPTION 'extra_option_not_addable: % / %',
          v_mod->>'group_name', v_mod->>'option_label' USING ERRCODE = 'check_violation';
      END IF;
      v_clean := v_clean || jsonb_build_array(jsonb_build_object(
        'group_name', v_mod->>'group_name', 'option_label', v_mod->>'option_label'));
    END LOOP;

    SELECT r.modifiers_resolved INTO v_resolved
      FROM _resolve_line_price_v2(v_item.product_id, v_item.quantity, v_clean,
                                  v_order.customer_id, false, false) r;

    v_merged := COALESCE(v_item.modifiers, '[]'::jsonb) || v_resolved;
    SELECT COALESCE(SUM((m->>'price_adjustment')::numeric), 0) INTO v_per_unit
      FROM jsonb_array_elements(v_merged) m;
    v_ingredients := COALESCE(v_item.modifier_ingredients_deducted, '[]'::jsonb)
      || COALESCE(_resolve_modifier_ingredients_v1(v_item.product_id, v_resolved, v_item.quantity), '[]'::jsonb);

    UPDATE order_items SET
      modifiers = v_merged,
      modifiers_total = round_idr(v_per_unit * v_item.quantity),
      line_total = round_idr((v_item.unit_price + v_per_unit) * v_item.quantity),
      modifier_ingredients_deducted = NULLIF(v_ingredients, '[]'::jsonb)
    WHERE id = v_item.id;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'order_item_id', v_item.id,
      'name', v_item.name_snapshot,
      'quantity', v_item.quantity,
      'added', v_resolved,
      'line_total', round_idr((v_item.unit_price + v_per_unit) * v_item.quantity)));
  END LOOP;

  PERFORM _recalc_order_totals(p_order_id);

  v_result := jsonb_build_object(
    'order_id', p_order_id,
    'lines', v_lines,
    'total', (SELECT total FROM orders WHERE id = p_order_id));

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_actor_profile, 'order.item_extras_added', 'orders', p_order_id,
            jsonb_build_object('idempotency_key', p_idempotency_key,
                               'lines', v_lines, 'source', v_source,
                               'session_id', p_session_id,
                               'adr', CASE WHEN p_session_id IS NULL THEN 'ADR-074' ELSE 'ADR-076' END));

  INSERT INTO order_item_extras_idempotency_keys (idempotency_key, order_id, actor_id, result)
    VALUES (p_idempotency_key, p_order_id, v_actor_profile, v_result);

  RETURN v_result;
END;
$function$;

COMMENT ON FUNCTION public.add_order_item_extras_v2(uuid, uuid, jsonb, uuid) IS
  'ADR-074/076 — ajoute des options multi_select à des lignes déjà envoyées (ajout seul, tracé). Sans session : tablette ; avec session : caisse.';

REVOKE ALL ON FUNCTION public.add_order_item_extras_v2(uuid, uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_order_item_extras_v2(uuid, uuid, jsonb, uuid) TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
