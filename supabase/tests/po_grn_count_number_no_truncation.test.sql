-- supabase/tests/po_grn_count_number_no_truncation.test.sql
-- Numéros de bon de commande, de réception et d'inventaire sans troncature
-- (migration 20261203000002).
--
-- `lpad(x, 4, '0')` tronquait toute valeur au-delà de 9999 : 10000 à 10009
-- donnaient « 1000 », et le deuxième bon du jour échouait sur `po_number`.
--
--   T1 — deux bons le même jour, compteur ≥ 10000 : numéros distincts
--   T2 — le suffixe du bon garde tous ses chiffres
--   T3 — deux réceptions, compteur ≥ 10000 : numéros GRN distincts et complets
--   T4 — next_count_number garde tous ses chiffres
--   T5 — aucune des quatre fonctions ne garde l'expression tronquante
--   T6 — anciennes versions retirées
--   T7 — anon n'exécute aucune des nouvelles versions
--
-- Les compteurs ne reculent jamais : `setval` ne les monte qu'au-dessus de
-- 10000, et un `setval` n'est pas annulé par le ROLLBACK (base dev partagée).

BEGIN;
\ir helpers/po_invoice_verified.sql

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(7);

DO $fix$
DECLARE
  v_cat_raw_id  UUID;
  v_supplier_id UUID;
  v_prod_id     UUID;
  v_mgr_uid     UUID;
  v_items       JSONB;
  v_r1          JSONB;
  v_r2          JSONB;
  v_g1          JSONB;
  v_g2          JSONB;
  v_item        UUID;
BEGIN
  SELECT id INTO v_cat_raw_id FROM categories WHERE category_type = 'raw_material' LIMIT 1;

  INSERT INTO suppliers (code, name, payment_terms_days, is_active)
    VALUES ('TNUM_SUPP', 'Number overflow supplier', 30, true)
    ON CONFLICT (code) DO UPDATE SET is_active = true, deleted_at = NULL
    RETURNING id INTO v_supplier_id;

  INSERT INTO products (sku, name, category_id, retail_price, current_stock, unit,
                        cost_price, product_type, is_active)
    VALUES ('TNUM_RAW', 'Number overflow raw product', v_cat_raw_id,
            5000, 0, 'kg', 3000, 'finished', true)
    ON CONFLICT (sku) DO UPDATE SET is_active = true, deleted_at = NULL
    RETURNING id INTO v_prod_id;

  SELECT auth_user_id INTO v_mgr_uid FROM user_profiles
    WHERE employee_code = 'EMP003' AND deleted_at IS NULL;
  PERFORM set_config('request.jwt.claim.sub', v_mgr_uid::text, true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_mgr_uid::text, 'role', 'authenticated')::text, true);

  -- Compteurs au-delà de la largeur de 4 chiffres, sans jamais reculer.
  PERFORM setval('purchase_orders_seq', greatest(10000, (SELECT last_value FROM purchase_orders_seq)));
  PERFORM setval('goods_receipt_notes_seq', greatest(10000, (SELECT last_value FROM goods_receipt_notes_seq)));

  v_items := jsonb_build_array(jsonb_build_object(
    'product_id', v_prod_id, 'quantity', 2, 'unit', 'kg', 'unit_cost', 3000));
  v_r1 := create_purchase_order_v4(p_supplier_id := v_supplier_id, p_items := v_items,
    p_payment_terms := 'credit', p_vat_rate := 0.0);
  v_r2 := create_purchase_order_v4(p_supplier_id := v_supplier_id, p_items := v_items,
    p_payment_terms := 'credit', p_vat_rate := 0.0);

  SELECT id INTO v_item FROM purchase_order_items WHERE po_id = (v_r1->>'po_id')::uuid;
  v_g1 := receive_purchase_order_v10((v_r1->>'po_id')::uuid,
    jsonb_build_array(jsonb_build_object('po_item_id', v_item, 'received_quantity', 1)));
  SELECT id INTO v_item FROM purchase_order_items WHERE po_id = (v_r2->>'po_id')::uuid;
  v_g2 := receive_purchase_order_v10((v_r2->>'po_id')::uuid,
    jsonb_build_array(jsonb_build_object('po_item_id', v_item, 'received_quantity', 1)));

  PERFORM set_config('tnum.po1', v_r1->>'po_number', true);
  PERFORM set_config('tnum.po2', v_r2->>'po_number', true);
  PERFORM set_config('tnum.grn1', v_g1->>'grn_number', true);
  PERFORM set_config('tnum.grn2', v_g2->>'grn_number', true);
END $fix$;

SELECT ok(
  current_setting('tnum.po1', true) <> current_setting('tnum.po2', true),
  'T1: two purchase orders on the same day get distinct numbers past 9999'
);

SELECT ok(
  split_part(current_setting('tnum.po1', true), '-', 3) ~ '^[0-9]{5,}$',
  'T2: the purchase order suffix keeps every digit'
);

SELECT ok(
  current_setting('tnum.grn1', true) <> current_setting('tnum.grn2', true)
  AND split_part(current_setting('tnum.grn1', true), '-', 3) ~ '^[0-9]{5,}$',
  'T3: goods receipt numbers past 9999 are distinct and keep every digit'
);

SELECT setval('inventory_counts_seq', greatest(10000, (SELECT last_value FROM inventory_counts_seq)));
SELECT ok(
  split_part(next_count_number(), '-', 3) ~ '^[0-9]{5,}$',
  'T4: next_count_number keeps every digit'
);

SELECT is(
  (SELECT count(*)::int FROM pg_proc
    WHERE proname IN ('create_purchase_order_v4', 'import_purchases_v3',
                      'receive_purchase_order_v10', 'next_count_number')
      AND prosrc ~* 'lpad\([^;]*,\s*4\s*,\s*''0''\)'),
  0,
  'T5: no number generator keeps the truncating lpad expression'
);

SELECT is(
  (SELECT count(*)::int FROM pg_proc
    WHERE proname IN ('create_purchase_order_v3', 'import_purchases_v2',
                      'receive_purchase_order_v8')),
  0,
  'T6: previous versions are dropped'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.create_purchase_order_v4(uuid,jsonb,date,date,text,numeric,text,uuid,numeric,numeric)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.import_purchases_v3(jsonb,boolean,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.receive_purchase_order_v10(uuid,jsonb,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.next_count_number()', 'EXECUTE'),
  'T7: anon cannot execute the new versions'
);

SELECT * FROM finish();

ROLLBACK;
