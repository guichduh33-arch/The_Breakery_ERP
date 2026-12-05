-- supabase/tests/antifraud_lot1_caisse.test.sql
--
-- Lot antifraude 1 (2026-12-05) — migration 20261205000004.
--   fire_counter_order_v15 : remise refusée au rejeu hors ligne ; prix serveur à
--     l'appoint du checkout, prix de la caisse repris et tracé s'il n'est plus
--     calculable (ADR-022 déc. 2) ; écart de prix tracé au rejeu hors ligne.
--   pay_existing_order_v27 : en ligne, session ouverte de l'appelant ; au rejeu,
--     session de la commande, aucune remise, session fermée tracée.
-- Exécuter via MCP execute_sql (BEGIN..ROLLBACK).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(16);
CREATE TEMP TABLE lot1_results (name text, passed boolean);

DO $test$
DECLARE
  actor uuid; profile uuid; other uuid;
  own_session uuid := gen_random_uuid(); foreign_session uuid := gen_random_uuid();
  product uuid := gen_random_uuid(); combo uuid := gen_random_uuid(); category uuid;
  nonce uuid := gen_random_uuid(); fire_key uuid := gen_random_uuid();
  line jsonb; envelope jsonb; v_order uuid; v_amount numeric;
  refused boolean; v_msg text;
BEGIN
  SELECT auth_user_id, id INTO actor, profile FROM user_profiles
    WHERE deleted_at IS NULL AND auth_user_id IS NOT NULL
      AND has_permission(auth_user_id, 'pos.sale.create')
      AND has_permission(auth_user_id, 'payments.process')
      AND has_permission(auth_user_id, 'sales.discount') LIMIT 1;
  IF actor IS NULL THEN RAISE EXCEPTION 'Missing test actor'; END IF;
  SELECT id INTO other FROM user_profiles WHERE deleted_at IS NULL AND id <> profile LIMIT 1;
  IF other IS NULL THEN RAISE EXCEPTION 'Missing second profile'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', actor)::text, true);

  UPDATE pos_sessions SET status='closed', closed_at=now(), closed_by=opened_by, closing_cash=0
    WHERE opened_by IN (profile, other) AND status='open';
  INSERT INTO pos_sessions(id, opened_by, opening_cash, status) VALUES
    (own_session, profile, 0, 'open'), (foreign_session, other, 0, 'open');
  SELECT id INTO category FROM categories WHERE deleted_at IS NULL LIMIT 1;
  INSERT INTO products(id, sku, name, category_id, retail_price, product_type, track_inventory)
    VALUES(product, 'LOT1-' || left(product::text,8), 'Lot1 fixture', category, 20000, 'finished', false);

  -- Ligne à prix client faux (1 000 IDR au lieu de 20 000).
  line := jsonb_build_object('product_id', product, 'quantity', 1, 'unit_price', 1000, 'modifiers', '[]'::jsonb);

  -- T1 : fire, rejeu hors ligne, remise de ligne → refus.
  refused := false;
  BEGIN
    PERFORM fire_counter_order_v15(gen_random_uuid(), own_session,
      jsonb_build_array(line || jsonb_build_object('discount_amount', 1000)),
      p_discount_authorized_by := profile, p_tolerate_unsellable := true, p_offline_replay := true);
  EXCEPTION WHEN SQLSTATE '23514' THEN refused := SQLERRM = 'discount_unavailable_offline'; END;
  INSERT INTO lot1_results VALUES ('T1 fire offline replay refuses a line discount', refused);

  -- T2-T3 : appoint du checkout en ligne → prix serveur, aucune trace d'écart.
  envelope := fire_counter_order_v15(gen_random_uuid(), own_session, jsonb_build_array(line),
    p_tolerate_unsellable := true);
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot1_results VALUES
    ('T2 checkout append uses the server price',
      (SELECT unit_price = 20000 AND line_total = 20000 FROM order_items WHERE order_id = v_order)),
    ('T3 checkout append at server price writes no price override',
      NOT EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.price_overridden'));

  -- T4 : appoint du checkout, option inconnue → pas de blocage (ADR-022 déc. 2) ;
  -- prix de base serveur, surcharge de la caisse, événement tracé.
  envelope := fire_counter_order_v15(gen_random_uuid(), own_session,
    jsonb_build_array(line || jsonb_build_object('modifiers', jsonb_build_array(
      jsonb_build_object('group_name', 'Ghost', 'option_label', 'Gone', 'price_adjustment', 500)))),
    p_tolerate_unsellable := true);
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot1_results VALUES ('T4 unpriceable checkout append keeps the server base price, traced',
    (SELECT unit_price = 20000 AND modifiers_total = 500 FROM order_items WHERE order_id = v_order)
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.price_overridden'
      AND metadata->>'source' = 'checkout_append_fallback' AND metadata->>'server_unit_price' IS NULL));

  -- T5 : rejeu hors ligne → prix caisse gardé, écart tracé avec le prix serveur.
  envelope := fire_counter_order_v15(gen_random_uuid(), own_session, jsonb_build_array(line),
    p_tolerate_unsellable := true, p_offline_replay := true);
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot1_results VALUES ('T5 offline replay keeps the till price and traces the gap',
    (SELECT unit_price = 1000 FROM order_items WHERE order_id = v_order)
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.price_overridden'
      AND metadata->>'source' = 'offline_fire_replay' AND (metadata->>'server_unit_price')::numeric = 20000));

  -- T6 : règlement, rejeu hors ligne, remise → refus.
  refused := false;
  BEGIN
    PERFORM pay_existing_order_v27(p_order_id := v_order,
      p_payment := jsonb_build_object('method','cash','amount',1,'cash_received',1),
      p_discount_amount := 1, p_discount_reason := 'lot1 T6', p_discount_authorized_by := profile,
      p_offline_replay := true, p_idempotency_key := gen_random_uuid());
  EXCEPTION WHEN SQLSTATE '23514' THEN refused := SQLERRM = 'discount_unavailable_offline'; END;
  INSERT INTO lot1_results VALUES ('T6 pay offline replay refuses an order discount', refused);

  -- T7 : rejeu hors ligne vers une autre session que celle de la commande → refus.
  refused := false;
  BEGIN
    PERFORM pay_existing_order_v27(p_order_id := v_order,
      p_payment := jsonb_build_object('method','cash','amount',1,'cash_received',1),
      p_session_id := foreign_session, p_offline_replay := true, p_idempotency_key := gen_random_uuid());
  EXCEPTION WHEN SQLSTATE '23514' THEN refused := SQLERRM = 'offline_replay_session_mismatch'; END;
  INSERT INTO lot1_results VALUES ('T7 pay offline replay cannot pick another session', refused);

  -- T8-T9 : session de la commande fermée → rejeu accepté, et tracé.
  UPDATE pos_sessions SET status='closed', closed_at=now(), closed_by=profile, closing_cash=0 WHERE id = own_session;
  SELECT SUM(line_total) INTO v_amount FROM order_items WHERE order_id = v_order;
  envelope := pay_existing_order_v27(p_order_id := v_order,
    p_payment := jsonb_build_object('method','cash','amount',v_amount,'cash_received',v_amount),
    p_offline_replay := true, p_idempotency_key := gen_random_uuid());
  INSERT INTO lot1_results VALUES
    ('T8 offline replay on a closed session still records the money',
      (SELECT count(*) = 1 FROM order_payments WHERE order_id = v_order)),
    ('T9 offline replay on a closed session is traced',
      EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.offline_replay_foreign_session'
        AND metadata->>'session_status' = 'closed' AND (metadata->>'session_id')::uuid = own_session));

  -- T10 : en ligne, session fermée de l'appelant → refus.
  refused := false;
  BEGIN
    PERFORM pay_existing_order_v27(p_order_id := v_order,
      p_payment := jsonb_build_object('method','cash','amount',1,'cash_received',1),
      p_session_id := own_session, p_idempotency_key := gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot1_results VALUES ('T10 online pay refuses a closed session', refused);

  -- T11 : en ligne, commande sur la session ouverte d'un autre → refus.
  own_session := gen_random_uuid();
  INSERT INTO pos_sessions(id, opened_by, opening_cash, status) VALUES (own_session, profile, 0, 'open');
  -- Depuis le lot 3, seul un rejeu hors ligne pose une commande sur la session d'un autre.
  envelope := fire_counter_order_v15(gen_random_uuid(), foreign_session, jsonb_build_array(line),
    p_tolerate_unsellable := true, p_offline_replay := true);
  v_order := (envelope->>'order_id')::uuid;
  SELECT SUM(line_total) INTO v_amount FROM order_items WHERE order_id = v_order;
  refused := false;
  BEGIN
    PERFORM pay_existing_order_v27(p_order_id := v_order,
      p_payment := jsonb_build_object('method','cash','amount',v_amount,'cash_received',v_amount),
      p_idempotency_key := gen_random_uuid());
  EXCEPTION WHEN SQLSTATE 'P0001' THEN refused := SQLERRM = 'no_open_shift'; END;
  INSERT INTO lot1_results VALUES ('T11 online pay refuses another cashier''s session', refused);

  -- T12 : témoin positif — même commande, encaissée sur la session de l'appelant.
  BEGIN
    PERFORM pay_existing_order_v27(p_order_id := v_order,
      p_payment := jsonb_build_object('method','cash','amount',v_amount,'cash_received',v_amount),
      p_session_id := own_session, p_idempotency_key := gen_random_uuid());
    v_msg := NULL;
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  INSERT INTO lot1_results VALUES ('T12 online pay on the caller''s open session succeeds: ' || COALESCE(v_msg, 'ok'),
    v_msg IS NULL AND (SELECT count(*) = 1 FROM order_payments WHERE order_id = v_order));

  -- T13 : appoint du checkout, combo à composant invalide envoyé à prix bas →
  -- rattrapage tracé, mais jamais sous le prix de base serveur du combo.
  INSERT INTO products(id, sku, name, category_id, retail_price, product_type, track_inventory, combo_base_price)
    VALUES(combo, 'LOT1C-' || left(combo::text,8), 'Lot1 combo fixture', category, 40000, 'combo', false, 40000);
  envelope := fire_counter_order_v15(gen_random_uuid(), own_session,
    jsonb_build_array(jsonb_build_object('product_id', combo, 'quantity', 1, 'unit_price', 1000,
      'modifiers', '[]'::jsonb, 'combo_components', jsonb_build_array(
        jsonb_build_object('product_id', product, 'quantity', 1)))),
    p_tolerate_unsellable := true);
  v_order := (envelope->>'order_id')::uuid;
  INSERT INTO lot1_results VALUES ('T13 tolerated combo never drops below its server base price',
    (SELECT unit_price = 40000 FROM order_items WHERE order_id = v_order)
    AND EXISTS (SELECT 1 FROM audit_logs WHERE entity_id = v_order AND action = 'order.combo_price_tolerated'));

  -- T14 : un ancien envoi remisé déjà traité reste idempotent au rejeu
  -- (le court-circuit précède le refus de remise).
  INSERT INTO discount_authorizations(id, manager_profile_id, scope, expires_at)
    VALUES(nonce, profile, 'discount', now() + interval '5 minutes');
  envelope := fire_counter_order_v15(fire_key, own_session,
    jsonb_build_array(line || jsonb_build_object('discount_amount', 1000)),
    p_discount_authorized_by := profile, p_discount_auth_id := nonce);
  envelope := fire_counter_order_v15(fire_key, own_session,
    jsonb_build_array(line || jsonb_build_object('discount_amount', 1000)),
    p_discount_authorized_by := profile, p_tolerate_unsellable := true, p_offline_replay := true);
  INSERT INTO lot1_results VALUES ('T14 an already-applied discounted fire replays idempotently',
    (envelope->>'idempotent_replay')::boolean);
END;
$test$;

SELECT ok(passed, name) FROM lot1_results;

SELECT is(has_function_privilege('anon',
  'public.fire_counter_order_v15(uuid,uuid,jsonb,uuid,text,order_type,uuid,boolean,text,uuid,uuid,boolean)', 'EXECUTE'),
  false, 'T15 anon cannot execute fire_counter_order_v15');
SELECT is(has_function_privilege('anon',
  'public.pay_existing_order_v27(uuid,jsonb,uuid,integer,uuid,numeric,text,numeric,text,uuid,uuid,jsonb,jsonb,boolean,uuid,boolean)', 'EXECUTE'),
  false, 'T16 anon cannot execute pay_existing_order_v27');

SELECT * FROM finish();
ROLLBACK;
