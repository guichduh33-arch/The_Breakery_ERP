-- supabase/tests/reports_lot_a_sales.test.sql
-- Audit des rapports, lot A (2026-12-04) — 14 assertions.
--
-- CE QUE CETTE SUITE PROTÈGE :
--  · get_staff_performance_v4 : une annulation complète compte UNE fois, dans
--    voids, jamais dans refunds (la v3 la comptait dans les deux) ;
--  · get_sales_by_hour_range_v1 : toute la période, au grain jour ISO × heure,
--    avec EXACTEMENT le chiffre de get_sales_by_hour_v5 jour par jour, et les
--    trois filtres de commande du socle S3-22.
--
--   T1  : staff v4 — voids 1 × 30k, refunds 1 × 20k (partiel seul)
--   T2  : staff v4 — revenue 150k, 2 commandes servies
--   T3  : staff v4 CASHIER → 42501
--   T4  : range — 168 lignes, toujours
--   T5  : range — mardi 10 h = 100k (1 commande), mercredi 15 h = 50k
--   T6  : range — somme de janvier = somme des v5 jour par jour
--   T7  : range — filtre order_type dine_in → 50k
--   T8  : range — filtre payment_method qris → 50k
--   T9  : range — filtre table_number 7 → 50k
--   T10 : range — bornes inversées → 22023
--   T11 : range — plus de 366 jours → 22023 range_too_long
--   T12 : range CASHIER → 42501
--   T13 : range — mardi 01:30 locale (lundi en UTC) tombe mardi 1 h
--   T14 : droits — ni PUBLIC ni anon n'exécutent, authenticated oui,
--         search_path fixé (staff v4 et range)
--
-- Utilisateurs seedés : Owner 00000000-0000-0000-0000-000000000001,
-- CASHIER 00000000-0000-0000-0000-000000000002.
-- Fenêtre de fixture : janvier 2025 (vide en dev). Lancé via mcp execute_sql
-- enveloppé dans BEGIN/ROLLBACK — auto-nettoyant.

BEGIN;
\ir helpers/released_report_days.sql
SELECT pg_temp.fixture_released_days(current_date-366,current_date);
\ir helpers/session.sql

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(14);

-- Fixture : A mardi 2025-01-07 10:30 à emporter, 100k, cash, remboursé 20k
-- (partiel) ; B mercredi 2025-01-08 15:00 sur place table 7, 50k, qris ;
-- C annulée le 2025-01-09 (30k), avec la ligne `refunds` is_full_void que
-- `void_order` écrit. D mardi 2025-02-04 01:30 locale (lundi 17:30 UTC),
-- 25k : hors de janvier, il ne touche aucun total de T1 à T12.
CREATE TEMP TABLE _la_fix ON COMMIT DROP AS
SELECT gen_random_uuid() AS oid_a, gen_random_uuid() AS oid_b, gen_random_uuid() AS oid_c,
       gen_random_uuid() AS oid_d,
       '00000000-0000-0000-0000-000000000001'::uuid AS owner,
       'f5430000-0000-4000-a000-000000000001'::uuid AS sid;

DO $$
DECLARE f RECORD;
BEGIN
  SELECT * INTO f FROM _la_fix;
  INSERT INTO orders (id, order_number, order_type, status, subtotal, tax_amount, total,
                      paid_at, session_id, served_by, table_number)
  VALUES
    (f.oid_a, '#PGTAP-LA-A', 'take_out', 'paid', 90909, 9091, 100000,
     '2025-01-07T10:30:00+08', f.sid, f.owner, NULL),
    (f.oid_b, '#PGTAP-LA-B', 'dine_in',  'paid', 45455, 4545, 50000,
     '2025-01-08T15:00:00+08', f.sid, f.owner, '7'),
    (f.oid_d, '#PGTAP-LA-D', 'take_out', 'paid', 22727, 2273, 25000,
     '2025-02-04T01:30:00+08', f.sid, f.owner, NULL);
  INSERT INTO orders (id, order_number, order_type, status, subtotal, tax_amount, total,
                      paid_at, session_id, served_by, voided_at, voided_by, void_reason)
  VALUES
    (f.oid_c, '#PGTAP-LA-C', 'take_out', 'voided', 27273, 2727, 30000,
     '2025-01-09T09:00:00+08', f.sid, f.owner, '2025-01-09T09:30:00+08', f.owner, 'pgtap');

  INSERT INTO order_payments (order_id, method, amount, paid_at, session_id)
  VALUES (f.oid_a, 'cash', 100000, '2025-01-07T10:30:00+08', f.sid),
         (f.oid_b, 'qris',  50000, '2025-01-08T15:00:00+08', f.sid),
         (f.oid_c, 'cash',  30000, '2025-01-09T09:00:00+08', f.sid),
         (f.oid_d, 'cash',  25000, '2025-02-04T01:30:00+08', f.sid);

  INSERT INTO refunds (refund_number, order_id, session_id, total, tax_refunded, reason,
                       refunded_by, authorized_by, is_full_void, created_at)
  VALUES
    ('RF-PGTAP-LA-1', f.oid_a, f.sid, 20000, 1818, 'pgtap partial',
     f.owner, f.owner, false, '2025-01-07T12:00:00+08'),
    ('RF-PGTAP-LA-2', f.oid_c, f.sid, 30000, 2727, 'pgtap void',
     f.owner, f.owner, true,  '2025-01-09T09:30:00+08');
END $$;

-- T1 + T2 staff v4 : ligne du propriétaire
DO $$
DECLARE v_r JSONB; v_row JSONB;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  v_r := get_staff_performance_v4('2025-01-01', '2025-01-31');
  SELECT e INTO v_row FROM jsonb_array_elements(v_r->'by_staff') e
   WHERE e->>'staff_id' = '00000000-0000-0000-0000-000000000001';
  PERFORM set_config('breakery.t1', COALESCE(
       (v_row->>'voids_count')::int = 1 AND (v_row->>'voids_value')::numeric = 30000
   AND (v_row->>'refunds_count')::int = 1 AND (v_row->>'refunds_value')::numeric = 20000,
    false)::text, false);
  PERFORM set_config('breakery.t2', COALESCE(
       (v_row->>'revenue')::numeric = 150000 AND (v_row->>'orders_served')::int = 2,
    false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t1')::boolean,
  'T1: staff v4 — a full void counts once (voids 30k), refunds keep the partial only (20k)');
SELECT ok(current_setting('breakery.t2')::boolean,
  'T2: staff v4 — revenue 150k over 2 served orders, voided order excluded');

-- T3 staff v4 CASHIER → 42501
DO $$
DECLARE v_caught BOOLEAN := false;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000002"}';
  BEGIN
    PERFORM get_staff_performance_v4('2025-01-01', '2025-01-31');
  EXCEPTION WHEN insufficient_privilege THEN v_caught := true;
  END;
  PERFORM set_config('breakery.t3', v_caught::text, false);
END $$;
SELECT ok(current_setting('breakery.t3')::boolean,
  'T3: get_staff_performance_v4 CASHIER raises 42501');

-- T4 + T5 + T6 range, sans filtre
DO $$
DECLARE v_n INT; v_tue NUMERIC; v_tue_n INT; v_wed NUMERIC;
        v_range NUMERIC; v_daily NUMERIC := 0; d DATE;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  SELECT COUNT(*) INTO v_n FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31');
  SELECT total, order_count INTO v_tue, v_tue_n
    FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31') WHERE dow = 2 AND hour = 10;
  SELECT total INTO v_wed
    FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31') WHERE dow = 3 AND hour = 15;
  SELECT SUM(total) INTO v_range FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31');
  FOR d IN SELECT generate_series('2025-01-01'::date, '2025-01-31'::date, interval '1 day')::date LOOP
    v_daily := v_daily + (SELECT SUM(total) FROM get_sales_by_hour_v5(d));
  END LOOP;
  PERFORM set_config('breakery.t4', (v_n = 168)::text, false);
  PERFORM set_config('breakery.t5', COALESCE(v_tue = 100000 AND v_tue_n = 1 AND v_wed = 50000, false)::text, false);
  PERFORM set_config('breakery.t6', COALESCE(v_range = v_daily AND v_range = 150000, false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t4')::boolean, 'T4: range returns 168 rows (7 ISO days x 24 hours)');
SELECT ok(current_setting('breakery.t5')::boolean, 'T5: Tuesday 10:00 = 100k (1 order), Wednesday 15:00 = 50k');
SELECT ok(current_setting('breakery.t6')::boolean, 'T6: range total equals the day-by-day v5 total (150k)');

-- T7 + T8 + T9 filtres
DO $$
DECLARE v_type NUMERIC; v_pay NUMERIC; v_table NUMERIC;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  SELECT SUM(total) INTO v_type  FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31', '{"order_type":"dine_in"}');
  SELECT SUM(total) INTO v_pay   FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31', '{"payment_method":"qris"}');
  SELECT SUM(total) INTO v_table FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31', '{"table_number":"7"}');
  PERFORM set_config('breakery.t7', COALESCE(v_type  = 50000, false)::text, false);
  PERFORM set_config('breakery.t8', COALESCE(v_pay   = 50000, false)::text, false);
  PERFORM set_config('breakery.t9', COALESCE(v_table = 50000, false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t7')::boolean, 'T7: order_type filter keeps the dine-in order only');
SELECT ok(current_setting('breakery.t8')::boolean, 'T8: payment_method filter keeps the QRIS order only');
SELECT ok(current_setting('breakery.t9')::boolean, 'T9: table_number filter keeps table 7 only');

-- T10 bornes inversées
DO $$
DECLARE v_state TEXT;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  BEGIN
    PERFORM * FROM get_sales_by_hour_range_v1('2025-01-31', '2025-01-01');
  EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE;
  END;
  PERFORM set_config('breakery.t10', COALESCE(v_state = '22023', false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t10')::boolean, 'T10: end before start raises 22023');

-- T11 plus de 366 jours
DO $$
DECLARE v_state TEXT; v_msg TEXT;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  BEGIN
    PERFORM * FROM get_sales_by_hour_range_v1('2024-01-01', '2025-01-31');
  EXCEPTION WHEN OTHERS THEN v_state := SQLSTATE; v_msg := SQLERRM;
  END;
  PERFORM set_config('breakery.t11',
    COALESCE(v_state = '22023' AND v_msg LIKE 'range_too_long%', false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t11')::boolean, 'T11: a range over 366 days raises range_too_long');

-- T12 CASHIER → 42501
DO $$
DECLARE v_caught BOOLEAN := false;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000002"}';
  BEGIN
    PERFORM * FROM get_sales_by_hour_range_v1('2025-01-01', '2025-01-31');
  EXCEPTION WHEN insufficient_privilege THEN v_caught := true;
  END;
  PERFORM set_config('breakery.t12', v_caught::text, false);
END $$;
SELECT ok(current_setting('breakery.t12')::boolean, 'T12: get_sales_by_hour_range_v1 CASHIER raises 42501');

-- T13 frontière de jour : le jour ISO se lit à l'heure MÉTIER, pas en UTC
DO $$
DECLARE v_tue NUMERIC; v_mon NUMERIC;
BEGIN
  SET LOCAL "request.jwt.claims" = '{"sub":"00000000-0000-0000-0000-000000000001"}';
  SELECT total INTO v_tue FROM get_sales_by_hour_range_v1('2025-02-01', '2025-02-28') WHERE dow = 2 AND hour = 1;
  SELECT SUM(total) INTO v_mon FROM get_sales_by_hour_range_v1('2025-02-01', '2025-02-28') WHERE dow = 1;
  PERFORM set_config('breakery.t13', COALESCE(v_tue = 25000 AND v_mon = 0, false)::text, false);
END $$;
SELECT ok(current_setting('breakery.t13')::boolean,
  'T13: a Tuesday 01:30 business-time order lands on Tuesday 01:00, not on Monday (UTC)');

-- T14 droits et search_path des deux fonctions
SELECT ok(
  (SELECT bool_and(
       NOT has_function_privilege('anon', fn, 'EXECUTE')
   AND has_function_privilege('authenticated', fn, 'EXECUTE')
   AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
                    WHERE p.oid = fn::regprocedure AND a.grantee = 0)
   AND EXISTS (SELECT 1 FROM pg_proc p, unnest(p.proconfig) c
                WHERE p.oid = fn::regprocedure AND c LIKE 'search_path=%'))
     FROM unnest(ARRAY['public.get_sales_by_hour_range_v1(date,date,jsonb)',
                       'public.get_staff_performance_v4(text,text)']) fn),
  'T14: neither PUBLIC nor anon may execute, authenticated may, search_path is pinned');

SELECT * FROM finish();
ROLLBACK;
