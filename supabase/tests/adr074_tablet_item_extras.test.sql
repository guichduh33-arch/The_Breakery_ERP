-- supabase/tests/adr074_tablet_item_extras.test.sql
--
-- ADR-074 — un serveur ajoute des extras à une ligne tablette déjà envoyée.
-- Ajout seulement, prix et ingrédients relus serveur, rejeu idempotent.

BEGIN;
SELECT plan(12);

DO $$
DECLARE
  v_auth  uuid;
  v_prod  uuid;
  v_ingr  uuid;
  v_unit  text;
  v_order uuid;
  v_item  uuid;
BEGIN
  SELECT up.auth_user_id INTO v_auth
    FROM user_profiles up
    WHERE up.auth_user_id IS NOT NULL AND up.deleted_at IS NULL
      AND has_permission(up.auth_user_id, 'sales.create')
    LIMIT 1;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'fixture: no profile with sales.create'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);

  SELECT id INTO v_prod FROM products
    WHERE is_active AND product_type <> 'combo' LIMIT 1;
  SELECT id, unit INTO v_ingr, v_unit FROM products
    WHERE is_active AND id <> v_prod AND unit IS NOT NULL LIMIT 1;
  IF v_ingr IS NULL THEN RAISE EXCEPTION 'fixture: need 2 active products'; END IF;

  -- Options propres au test (niveau produit, prioritaires sur la catégorie).
  INSERT INTO product_modifiers (product_id, group_name, group_type, option_label,
                                 price_adjustment, ingredients_to_deduct)
    VALUES (v_prod, 'ADR074 Extra', 'multi_select', 'Cheese', 5000,
            jsonb_build_array(jsonb_build_object('product_id', v_ingr, 'qty', 10, 'unit', v_unit))),
           (v_prod, 'ADR074 Extra', 'multi_select', 'Ham', 8000, '[]'::jsonb),
           (v_prod, 'ADR074 Size', 'single_select', 'Large', 4000, '[]'::jsonb);

  INSERT INTO orders (order_number, order_type, status, created_via,
                      table_number, sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#T074', 'dine_in', 'pending_payment', 'tablet', '4', now(), 0, 0, 0)
    RETURNING id INTO v_order;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_order, v_prod, 'Sandwich', 20000, 2, 40000, true, 'pending', now())
    RETURNING id INTO v_item;

  PERFORM set_config('a074.order', v_order::text, true);
  PERFORM set_config('a074.item', v_item::text, true);
  PERFORM set_config('a074.ingr', v_ingr::text, true);
END $$;

-- T1 — anon n'exécute pas la RPC.
SELECT ok(
  NOT has_function_privilege('anon', 'public.add_order_item_extras_v1(uuid,uuid,jsonb)', 'execute'),
  'anon ne peut pas appeler add_order_item_extras_v1'
);

-- T2 — 2× Cheese + Ham sur une ligne de 2 articles.
SELECT lives_ok(
  format($q$SELECT add_order_item_extras_v1('00000000-0000-4000-8000-000000000074'::uuid, %L::uuid,
    jsonb_build_array(jsonb_build_object('order_item_id', %L, 'modifiers', jsonb_build_array(
      jsonb_build_object('group_name','ADR074 Extra','option_label','Cheese','price_adjustment',1),
      jsonb_build_object('group_name','ADR074 Extra','option_label','Cheese'),
      jsonb_build_object('group_name','ADR074 Extra','option_label','Ham')))))$q$,
    current_setting('a074.order'), current_setting('a074.item')),
  'ajoute deux fromages et un jambon a une ligne envoyee'
);

-- T3 — prix relu serveur (le 1 envoyé par le client est ignoré).
SELECT is(
  (SELECT line_total FROM order_items WHERE id = current_setting('a074.item')::uuid),
  76000::numeric,
  'line_total = (20 000 + 2x5 000 + 8 000) x 2'
);

SELECT is(
  (SELECT modifiers_total FROM order_items WHERE id = current_setting('a074.item')::uuid),
  36000::numeric,
  'modifiers_total = 18 000 x 2'
);

SELECT is(
  (SELECT jsonb_array_length(modifiers) FROM order_items WHERE id = current_setting('a074.item')::uuid),
  3,
  'une entree par unite d extra'
);

-- T6 — ingrédients : 10 par fromage, 2 fromages, 2 articles.
SELECT is(
  (SELECT SUM((d->>'qty_base')::numeric) FROM order_items oi,
          jsonb_array_elements(oi.modifier_ingredients_deducted) d
    WHERE oi.id = current_setting('a074.item')::uuid
      AND (d->>'product_id')::uuid = current_setting('a074.ingr')::uuid),
  40::numeric,
  'ingredients des extras ajoutes au destockage du paiement'
);

-- T7 — le total de la commande suit.
SELECT is(
  (SELECT total FROM orders WHERE id = current_setting('a074.order')::uuid),
  76000::numeric,
  'le total de la commande est recalcule'
);

-- T8 — rejeu : même résultat, rien n'est ajouté deux fois.
SELECT add_order_item_extras_v1('00000000-0000-4000-8000-000000000074'::uuid,
  current_setting('a074.order')::uuid,
  jsonb_build_array(jsonb_build_object('order_item_id', current_setting('a074.item'),
    'modifiers', jsonb_build_array(jsonb_build_object('group_name','ADR074 Extra','option_label','Ham')))));
SELECT is(
  (SELECT line_total FROM order_items WHERE id = current_setting('a074.item')::uuid),
  76000::numeric,
  'un rejeu de la meme cle ne rajoute rien'
);

-- T9 — trace d'audit.
SELECT is(
  (SELECT count(*)::int FROM audit_logs
    WHERE action = 'order.item_extras_added'
      AND entity_id = current_setting('a074.order')::uuid),
  1,
  'un seul audit order.item_extras_added'
);

-- T10 — une option à choix unique ne s'ajoute pas après envoi.
SELECT throws_ok(
  format($q$SELECT add_order_item_extras_v1(gen_random_uuid(), %L::uuid,
    jsonb_build_array(jsonb_build_object('order_item_id', %L, 'modifiers', jsonb_build_array(
      jsonb_build_object('group_name','ADR074 Size','option_label','Large')))))$q$,
    current_setting('a074.order'), current_setting('a074.item')),
  '23514', NULL,
  'refuse une option single_select'
);

-- T11 — option inconnue.
SELECT throws_ok(
  format($q$SELECT add_order_item_extras_v1(gen_random_uuid(), %L::uuid,
    jsonb_build_array(jsonb_build_object('order_item_id', %L, 'modifiers', jsonb_build_array(
      jsonb_build_object('group_name','ADR074 Extra','option_label','Caviar')))))$q$,
    current_setting('a074.order'), current_setting('a074.item')),
  '23514', NULL,
  'refuse une option inconnue'
);

-- T12 — commande introuvable ou déjà payée.
SELECT throws_ok(
  format($q$SELECT add_order_item_extras_v1(gen_random_uuid(), gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('order_item_id', %L, 'modifiers', jsonb_build_array(
      jsonb_build_object('group_name','ADR074 Extra','option_label','Ham')))))$q$,
    current_setting('a074.item')),
  'P0002', NULL,
  'refuse une commande qui n est pas une commande tablette ouverte'
);

SELECT * FROM finish();
ROLLBACK;
