-- supabase/tests/b2b_cancel_display_restore.test.sql
-- ADR-065 (remplace partiellement ADR-036) : le retrait B2B déduit la vitrine,
-- l'annulation lui rend exactement ce que ce retrait a déduit.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
\ir helpers/catalog.sql
SELECT plan(4);

DO $$
DECLARE
  v_auth UUID; v_cust UUID; v_prod UUID;
  v_res jsonb; v_order UUID;
  v_disp_before numeric; v_disp_sold numeric; v_disp_after numeric;
  v_stock_before numeric; v_stock_after numeric;
  v_dm_before int; v_dm_after int;
BEGIN
  -- Acteur : il faut les DEUX droits, créer et annuler.
  SELECT up.auth_user_id INTO v_auth FROM user_profiles up
   WHERE up.deleted_at IS NULL AND up.is_active AND up.auth_user_id IS NOT NULL
     -- ADR-055 règle 7 (2026-12-05) : annuler une commande retirée = SUPER_ADMIN.
     AND up.role_code = 'SUPER_ADMIN'
     AND has_permission(up.auth_user_id,'pos.sale.create')
     AND has_permission(up.auth_user_id,'b2b.order.cancel')
   ORDER BY up.employee_code LIMIT 1;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'Aucun profil actif porteur de pos.sale.create + b2b.order.cancel'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);

  SELECT id INTO v_cust FROM customers
   WHERE customer_type='b2b' AND deleted_at IS NULL ORDER BY created_at LIMIT 1;
  IF v_cust IS NULL THEN RAISE EXCEPTION 'Aucun client B2B'; END IF;

  -- Produit de vitrine réel, choisi par ses données et non par un UUID en dur :
  -- un identifiant figé pourrit à la première purge de la base dev.
  SELECT p.id INTO v_prod
    FROM products p JOIN display_stock ds ON ds.product_id = p.id
   WHERE p.is_display_item AND p.deleted_at IS NULL AND COALESCE(p.track_inventory,true)
     AND ds.quantity >= 3 AND p.current_stock >= 3
   ORDER BY ds.quantity DESC LIMIT 1;
  IF v_prod IS NULL THEN RAISE EXCEPTION 'Aucun produit de vitrine avec assez de stock'; END IF;

  SELECT quantity      INTO v_disp_before  FROM display_stock WHERE product_id=v_prod;
  SELECT current_stock INTO v_stock_before FROM products      WHERE id=v_prod;
  SELECT count(*)      INTO v_dm_before    FROM display_movements WHERE product_id=v_prod;

  v_res := create_b2b_order_v12(v_cust,
             jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 2)),
             NULL, NULL, gen_random_uuid());
  v_order := (v_res->>'order_id')::uuid;
  PERFORM update_b2b_pickup_v4(v_order,NULL,true);

  SELECT quantity INTO v_disp_sold FROM display_stock WHERE product_id=v_prod;

  UPDATE public.user_profiles SET pin_hash=hash_pin('112233'),failed_login_attempts=0,locked_until=NULL WHERE auth_user_id=auth.uid(); PERFORM cancel_b2b_order_v7(v_order,'pgTAP display restore check','112233', gen_random_uuid());

  SELECT quantity      INTO v_disp_after  FROM display_stock WHERE product_id=v_prod;
  SELECT current_stock INTO v_stock_after FROM products      WHERE id=v_prod;
  SELECT count(*)      INTO v_dm_after    FROM display_movements WHERE product_id=v_prod;

  PERFORM set_config('breakery.disp_before',  v_disp_before::text,  true);
  PERFORM set_config('breakery.disp_sold',    v_disp_sold::text,    true);
  PERFORM set_config('breakery.disp_after',   v_disp_after::text,   true);
  PERFORM set_config('breakery.stock_before', v_stock_before::text, true);
  PERFORM set_config('breakery.stock_after',  v_stock_after::text,  true);
  PERFORM set_config('breakery.dm_delta',    (v_dm_after - v_dm_before)::text, true);
END $$;

-- T1 et T2 vérifient la vitrine à chaque étape ; la déduction positive du
-- général est contrôlée par b2b_display_aware_stock et b2b_independent_display_stock.
SELECT is(current_setting('breakery.disp_sold')::numeric,
          current_setting('breakery.disp_before')::numeric - 2,
          'T1 le retrait B2B déduit 2 de display_stock');

SELECT is(current_setting('breakery.disp_after')::numeric,
          current_setting('breakery.disp_before')::numeric,
          'T2 après annulation, display_stock revient à son niveau initial');

SELECT is(current_setting('breakery.stock_after')::numeric,
          current_setting('breakery.stock_before')::numeric,
          'T3 après annulation, products.current_stock est revenu à son niveau initial');

SELECT is(current_setting('breakery.dm_delta')::int, 2,
          'T4 le retrait et la restitution B2B créent chacun un mouvement vitrine');

SELECT * FROM finish();
ROLLBACK;
