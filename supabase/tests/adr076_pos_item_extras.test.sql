-- supabase/tests/adr076_pos_item_extras.test.sql
--
-- ADR-076 — la caisse ajoute des extras à une ligne déjà envoyée en cuisine
-- (add_order_item_extras_v2 avec session). Le chemin tablette sans session
-- (ADR-074) reste inchangé.

BEGIN;
SELECT plan(15);

DO $$
DECLARE
  v_auth    uuid;
  v_prof    uuid;
  v_sess    uuid;
  v_closed  uuid;
  v_prod    uuid;
  v_pos     uuid;
  v_pos_it  uuid;
  v_disc_it uuid;
  v_tab     uuid;
  v_tab_it  uuid;
  v_free    uuid;
  v_free_it uuid;
  v_other   uuid;
  v_paid    uuid;
  v_paid_it uuid;
BEGIN
  SELECT up.auth_user_id, up.id INTO v_auth, v_prof
    FROM user_profiles up
    WHERE up.auth_user_id IS NOT NULL AND up.deleted_at IS NULL
      AND has_permission(up.auth_user_id, 'sales.create')
    LIMIT 1;
  IF v_auth IS NULL THEN RAISE EXCEPTION 'fixture: no profile with sales.create'; END IF;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);

  SELECT id INTO v_sess FROM pos_sessions
    WHERE status = 'open' AND opened_by = v_prof ORDER BY opened_at DESC LIMIT 1;
  IF v_sess IS NULL THEN
    INSERT INTO pos_sessions (opened_by, opening_cash, status) VALUES (v_prof, 0, 'open')
      RETURNING id INTO v_sess;
  END IF;
  INSERT INTO pos_sessions (opened_by, opening_cash, status, closed_at, closed_by, closing_cash)
    VALUES (v_prof, 0, 'closed', now(), v_prof, 0) RETURNING id INTO v_closed;

  SELECT id INTO v_prod FROM products WHERE is_active AND product_type <> 'combo' LIMIT 1;
  IF v_prod IS NULL THEN RAISE EXCEPTION 'fixture: need an active product'; END IF;

  INSERT INTO product_modifiers (product_id, group_name, group_type, option_label,
                                 price_adjustment, ingredients_to_deduct)
    VALUES (v_prod, 'ADR076 Extra', 'multi_select', 'Cheese', 5000, '[]'::jsonb),
           (v_prod, 'ADR076 Size', 'single_select', 'Large', 4000, '[]'::jsonb);

  -- Commande née à la caisse, sur la session ouverte de l'appelant.
  INSERT INTO orders (order_number, order_type, status, created_via, session_id,
                      sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#P076', 'take_out', 'pending_payment', 'pos', v_sess, now(), 0, 0, 0)
    RETURNING id INTO v_pos;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_pos, v_prod, 'Croque', 30000, 1, 30000, true, 'pending', now())
    RETURNING id INTO v_pos_it;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, discount_amount, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_pos, v_prod, 'Croque remise', 30000, 1, 25000, 5000, true, 'pending', now())
    RETURNING id INTO v_disc_it;

  -- Commande tablette reprise à la caisse (session posée par la reprise).
  INSERT INTO orders (order_number, order_type, status, created_via, session_id,
                      table_number, sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#T076', 'dine_in', 'pending_payment', 'tablet', v_sess, '7', now(), 0, 0, 0)
    RETURNING id INTO v_tab;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_tab, v_prod, 'Croque', 30000, 2, 60000, true, 'pending', now())
    RETURNING id INTO v_tab_it;

  -- Commande tablette non reprise (chemin ADR-074, sans session).
  INSERT INTO orders (order_number, order_type, status, created_via,
                      table_number, sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#F076', 'dine_in', 'pending_payment', 'tablet', '8', now(), 0, 0, 0)
    RETURNING id INTO v_free;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_free, v_prod, 'Croque', 30000, 1, 30000, true, 'pending', now())
    RETURNING id INTO v_free_it;

  -- Commande caisse d'une autre session (close).
  INSERT INTO orders (order_number, order_type, status, created_via, session_id,
                      sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#O076', 'take_out', 'pending_payment', 'pos', v_closed, now(), 0, 0, 0)
    RETURNING id INTO v_other;

  -- Commande caisse déjà payée.
  INSERT INTO orders (order_number, order_type, status, created_via, session_id,
                      sent_to_kitchen_at, subtotal, tax_amount, total)
    VALUES ('#Y076', 'take_out', 'paid', 'pos', v_sess, now(), 30000, 0, 30000)
    RETURNING id INTO v_paid;
  INSERT INTO order_items (order_id, product_id, name_snapshot, unit_price, quantity,
                           line_total, is_locked, kitchen_status, sent_to_kitchen_at)
    VALUES (v_paid, v_prod, 'Croque', 30000, 1, 30000, true, 'pending', now())
    RETURNING id INTO v_paid_it;

  PERFORM set_config('a076.sess', v_sess::text, true);
  PERFORM set_config('a076.closed', v_closed::text, true);
  PERFORM set_config('a076.pos', v_pos::text, true);
  PERFORM set_config('a076.pos_it', v_pos_it::text, true);
  PERFORM set_config('a076.disc_it', v_disc_it::text, true);
  PERFORM set_config('a076.tab', v_tab::text, true);
  PERFORM set_config('a076.tab_it', v_tab_it::text, true);
  PERFORM set_config('a076.free', v_free::text, true);
  PERFORM set_config('a076.free_it', v_free_it::text, true);
  PERFORM set_config('a076.other', v_other::text, true);
  PERFORM set_config('a076.paid', v_paid::text, true);
  PERFORM set_config('a076.paid_it', v_paid_it::text, true);
END $$;

-- Gabarit d'un appel : (clé, commande, ligne, option, session).
CREATE FUNCTION pg_temp.extras_call(p_key text, p_order text, p_item text, p_option text, p_session text)
RETURNS text LANGUAGE sql AS $f$
  SELECT format($q$SELECT add_order_item_extras_v2(%s, %L::uuid,
    jsonb_build_array(jsonb_build_object('order_item_id', %L, 'modifiers', jsonb_build_array(
      jsonb_build_object('group_name', %L, 'option_label', %L)))), %s)$q$,
    p_key, p_order, p_item,
    CASE WHEN p_option = 'Large' THEN 'ADR076 Size' ELSE 'ADR076 Extra' END, p_option,
    COALESCE(quote_literal(p_session) || '::uuid', 'NULL'));
$f$;

-- T1 — anon n'exécute pas la RPC.
SELECT ok(
  NOT has_function_privilege('anon', 'public.add_order_item_extras_v2(uuid,uuid,jsonb,uuid)', 'execute'),
  'anon ne peut pas appeler add_order_item_extras_v2'
);

-- T2 — la caisse ajoute un fromage à sa ligne envoyée.
SELECT lives_ok(
  pg_temp.extras_call($k$'00000000-0000-4000-8000-000000000076'::uuid$k$,
    current_setting('a076.pos'), current_setting('a076.pos_it'), 'Cheese', current_setting('a076.sess')),
  'la caisse ajoute un extra a une ligne envoyee'
);

-- T3 — prix relu serveur.
SELECT is(
  (SELECT line_total FROM order_items WHERE id = current_setting('a076.pos_it')::uuid),
  35000::numeric,
  'line_total = 30 000 + 5 000'
);

-- T4 — le total de la commande suit (35 000 + 25 000 de la ligne remisée).
SELECT is(
  (SELECT total FROM orders WHERE id = current_setting('a076.pos')::uuid),
  (SELECT SUM(line_total) FROM order_items
    WHERE order_id = current_setting('a076.pos')::uuid AND NOT is_cancelled),
  'le total de la commande caisse est recalcule'
);

-- T5 — trace d'audit : origine caisse, ADR-076.
SELECT is(
  (SELECT metadata->>'source' || ' ' || (metadata->>'adr') FROM audit_logs
    WHERE action = 'order.item_extras_added'
      AND entity_id = current_setting('a076.pos')::uuid),
  'pos ADR-076',
  'audit order.item_extras_added marque la caisse'
);

-- T6 — rejeu : rien n'est ajouté deux fois.
SELECT lives_ok(
  pg_temp.extras_call($k$'00000000-0000-4000-8000-000000000076'::uuid$k$,
    current_setting('a076.pos'), current_setting('a076.pos_it'), 'Cheese', current_setting('a076.sess')),
  'le rejeu de la meme cle repond sans erreur'
);
SELECT is(
  (SELECT line_total FROM order_items WHERE id = current_setting('a076.pos_it')::uuid),
  35000::numeric,
  'le rejeu ne rajoute rien'
);

-- T7 — une commande tablette reprise à la caisse s'étend aussi.
SELECT lives_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.tab'),
    current_setting('a076.tab_it'), 'Cheese', current_setting('a076.sess')),
  'la caisse etend une commande tablette reprise sur sa session'
);

-- T8 — sans session, une commande caisse est refusée (chemin tablette inchangé).
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.pos'),
    current_setting('a076.pos_it'), 'Cheese', NULL),
  'P0002', NULL,
  'sans session, seule une commande tablette est extensible'
);

-- T9 — sans session, une commande tablette non reprise reste extensible (ADR-074).
SELECT lives_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.free'),
    current_setting('a076.free_it'), 'Cheese', NULL),
  'le chemin tablette ADR-074 fonctionne toujours'
);

-- T10 — une session close ou d'un autre caissier est refusée.
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.pos'),
    current_setting('a076.pos_it'), 'Cheese', current_setting('a076.closed')),
  'P0001', NULL,
  'refuse une session qui n est pas ouverte par l appelant'
);

-- T11 — une commande d'une autre session est refusée.
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.other'),
    current_setting('a076.pos_it'), 'Cheese', current_setting('a076.sess')),
  'P0002', NULL,
  'refuse une commande rattachee a une autre session'
);

-- T12 — une commande payée est refusée.
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.paid'),
    current_setting('a076.paid_it'), 'Cheese', current_setting('a076.sess')),
  'P0002', NULL,
  'refuse une commande deja payee'
);

-- T13 — une ligne remisée est refusée.
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.pos'),
    current_setting('a076.disc_it'), 'Cheese', current_setting('a076.sess')),
  '23514', NULL,
  'refuse une ligne remisee'
);

-- T14 — une option à choix unique est refusée.
SELECT throws_ok(
  pg_temp.extras_call('gen_random_uuid()', current_setting('a076.pos'),
    current_setting('a076.pos_it'), 'Large', current_setting('a076.sess')),
  '23514', NULL,
  'refuse une option single_select'
);

SELECT * FROM finish();
ROLLBACK;
