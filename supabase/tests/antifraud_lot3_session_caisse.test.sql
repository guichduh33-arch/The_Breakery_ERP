-- supabase/tests/antifraud_lot3_session_caisse.test.sql
--
-- Lot antifraude 3 (2026-12-05) — migration 20261205000006.
--   fire_counter_order_v15 : en ligne, session ouverte de l'appelant ; au rejeu
--     hors ligne, session close ou d'un autre acceptée et tracée.
--   hold_fired_order_v6, pickup_tablet_order_v3 : session ouverte de l'appelant.
--   discard_held_order_v3 retirée aux rôles applicatifs ; anciennes versions retirées.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(12);
CREATE TEMP TABLE lot3_results (name text, passed boolean);

DO $test$
DECLARE
  actor uuid; profile uuid; other uuid;
  own_session uuid := gen_random_uuid(); foreign_session uuid := gen_random_uuid();
  closed_session uuid := gen_random_uuid();
  product uuid := gen_random_uuid(); category uuid; tablet_order uuid;
  line jsonb; envelope jsonb; v_order uuid; refused boolean;
BEGIN
  SELECT auth_user_id, id INTO actor, profile FROM user_profiles
    WHERE deleted_at IS NULL AND auth_user_id IS NOT NULL
      AND has_permission(auth_user_id, 'pos.sale.create')
      AND has_permission(auth_user_id, 'payments.process') LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'Missing test actor'; END IF;
  SELECT id INTO other FROM user_profiles WHERE deleted_at IS NULL AND id <> profile LIMIT 1;
  IF other IS NULL THEN RAISE EXCEPTION 'Missing second profile'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', actor)::text, true);

  UPDATE pos_sessions SET status='closed', closed_at=now(), closed_by=opened_by, closing_cash=0
    WHERE opened_by IN (profile, other) AND status='open';
  INSERT INTO pos_sessions(id, opened_by, opening_cash, status) VALUES
    (own_session, profile, 0, 'open'), (foreign_session, other, 0, 'open');
  INSERT INTO pos_sessions(id, opened_by, opening_cash, status, closed_at, closed_by, closing_cash)
    VALUES (closed_session, profile, 0, 'closed', now(), profile, 0);
  SELECT id INTO category FROM categories WHERE deleted_at IS NULL LIMIT 1;
  INSERT INTO products(id, sku, name, category_id, retail_price, product_type, track_inventory)
    VALUES(product, 'LOT3-' || left(product::text,8), 'Lot3 fixture', category, 20000, 'finished', false);
  line := jsonb_build_object('product_id', product, 'quantity', 1, 'unit_price', 20000, 'modifiers', '[]'::jsonb);

  -- T1 : en ligne, la session d'un collègue est refusée.
  refused := false;
  BEGIN
    PERFORM fire_counter_order_v15(gen_random_uuid(), foreign_session, jsonb_build_array(line));
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot3_results VALUES ('T1 online fire refuses a colleague''s session', refused);

  -- T2 : en ligne, sa propre session close est refusée.
  refused := false;
  BEGIN
    PERFORM fire_counter_order_v15(gen_random_uuid(), closed_session, jsonb_build_array(line));
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot3_results VALUES ('T2 online fire refuses a closed session', refused);

  -- T3 : en ligne, sa session ouverte passe, sans trace d'écart de session.
  envelope := fire_counter_order_v15(gen_random_uuid(), own_session, jsonb_build_array(line));
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot3_results VALUES ('T3 online fire on the caller''s open session works, no foreign-session trace',
    (SELECT session_id = own_session FROM orders WHERE id = v_order)
    AND NOT EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.offline_replay_foreign_session'));

  -- T4 : remise en attente sur la session d'un collègue → refus ; sur la sienne → ok.
  refused := false;
  BEGIN
    PERFORM hold_fired_order_v6(v_order, foreign_session);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot3_results VALUES ('T4 hold refuses a colleague''s session', refused);
  PERFORM hold_fired_order_v6(v_order, own_session);
  INSERT INTO lot3_results VALUES ('T5 hold on the caller''s session works',
    (SELECT is_held FROM orders WHERE id = v_order));

  -- T6 : rejeu hors ligne sur une session close : accepté (ADR-018) et tracé.
  envelope := fire_counter_order_v15(gen_random_uuid(), closed_session, jsonb_build_array(line),
    p_tolerate_unsellable := true, p_offline_replay := true);
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot3_results VALUES ('T6 offline replay on a closed session is kept and traced',
    EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.offline_replay_foreign_session'
      AND actor_id = profile AND metadata->>'session_status' = 'closed'));

  -- T7-T8 : reprise d'une commande tablette.
  INSERT INTO orders(order_number, order_type, status, created_via, session_id, subtotal, tax_amount, total)
    VALUES('LOT3-T-' || left(gen_random_uuid()::text, 8), 'dine_in', 'pending_payment', 'tablet', NULL, 0, 0, 0)
    RETURNING id INTO tablet_order;
  refused := false;
  BEGIN
    PERFORM pickup_tablet_order_v3(tablet_order, foreign_session);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot3_results VALUES ('T7 tablet pickup refuses a colleague''s session', refused);
  PERFORM pickup_tablet_order_v3(tablet_order, own_session);
  INSERT INTO lot3_results VALUES ('T8 tablet pickup binds the order to the caller''s session',
    (SELECT session_id = own_session AND status = 'pending_payment' FROM orders WHERE id = tablet_order));
END
$test$;

SELECT ok(passed, name) FROM lot3_results ORDER BY name;

SELECT ok(NOT has_function_privilege('authenticated', 'public.discard_held_order_v3(uuid, text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.discard_held_order_v3(uuid, text)', 'EXECUTE'),
  'T9 held orders cannot be hard-deleted by application roles');
SELECT ok(to_regprocedure('public.fire_counter_order_v14(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean)') IS NULL
  AND to_regprocedure('public.hold_fired_order_v5(uuid, uuid)') IS NULL
  AND to_regprocedure('public.pickup_tablet_order_v2(uuid, uuid)') IS NULL,
  'T10 previous versions are dropped');
SELECT ok(to_regprocedure('public.defer_pos_order_v1(uuid, uuid, uuid, uuid, integer, numeric, text, numeric, text, uuid, uuid, jsonb)') IS NULL
  AND to_regprocedure('public.settle_pos_outstanding_v1(uuid, payment_method, numeric, uuid, uuid)') IS NULL,
  'T11 stale money-path versions are dropped');
SELECT ok(NOT has_function_privilege('anon', 'public.fire_counter_order_v15(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.hold_fired_order_v6(uuid, uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.pickup_tablet_order_v3(uuid, uuid)', 'EXECUTE'),
  'T12 anon cannot execute the new versions');

SELECT * FROM finish();
ROLLBACK;
