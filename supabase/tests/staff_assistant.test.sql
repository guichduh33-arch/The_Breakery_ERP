-- ADR-071 — assistant opérationnel du back-office.
--   staff_assistant_messages (ajout seul), _staff_assistant_context_v1 (contexte borné),
--   begin_staff_assistant_turn_v1 / record_staff_assistant_answer_v1 (EF, service_role),
--   list/get_staff_assistant_conversation(s)_v1 (super admin).
-- Les appels EF tournent sous postgres ; les droits sont testés à part.
-- Comptes, bons, dépenses et échanges disparaissent au ROLLBACK.
BEGIN;
\ir helpers/expense_terms.sql
\ir helpers/pin_session.sql
SELECT plan(50);

CREATE TEMP TABLE sat(k text PRIMARY KEY, id uuid);
CREATE FUNCTION pg_temp.v(p_key text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM sat WHERE k = p_key $$;
-- Un tour tel que l'EF l'ouvre.
CREATE FUNCTION pg_temp.turn(p_session text, p_conv text, p_key uuid, p_q text,
  p_type text DEFAULT NULL, p_entity text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.begin_staff_assistant_turn_v1(pg_temp.v(p_session), pg_temp.v(p_conv), p_key, p_q,
    '/backoffice/test', jsonb_build_object('page_title', 'Test', 'errors', jsonb_build_array('Boom')),
    p_type, pg_temp.v(p_entity)) $$;

DO $fixture$
DECLARE
  oa uuid := gen_random_uuid(); op uuid := gen_random_uuid();   -- super admin
  ba uuid := gen_random_uuid(); bp uuid := gen_random_uuid();   -- acheteur : lit bons et dépenses
  ca uuid := gen_random_uuid(); cp uuid := gen_random_uuid();   -- caissier : ne lit ni bons ni dépenses
  cat uuid := gen_random_uuid(); s uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  po uuid; v_acct uuid; v_ecat uuid; v_term uuid;
  e_own uuid := gen_random_uuid(); e_other uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users(id) VALUES (oa), (ba), (ca);
  INSERT INTO user_profiles(id, auth_user_id, role_code, full_name, employee_code, is_active, pin_hash) VALUES
    (op, oa, 'SUPER_ADMIN', 'SAT owner',   'SAT-O-'||left(op::text,8), true, public.hash_pin('246810')),
    (bp, ba, 'ADMIN',       'SAT buyer',   'SAT-B-'||left(bp::text,8), true, public.hash_pin('135791')),
    (cp, ca, 'CASHIER',     'SAT cashier', 'SAT-C-'||left(cp::text,8), true, public.hash_pin('975310'));
  INSERT INTO user_permission_overrides(user_profile_id, permission_code, is_granted, reason) VALUES
    (bp, 'purchasing.po.read', true, 'pgtap: buyer reads POs'),
    (bp, 'expenses.read', true, 'pgtap: buyer reads expenses'),
    (cp, 'purchasing.po.read', false, 'pgtap: cashier without PO read'),
    (cp, 'expenses.read', false, 'pgtap: cashier without expense read'),
    (cp, 'expenses.manage', false, 'pgtap: cashier without expense manage');
  INSERT INTO categories(id, name, slug, category_type) VALUES (cat, 'SAT fixture', 'sat-'||cat, 'raw_material');
  INSERT INTO suppliers(id, code, name, payment_terms_days, is_active)
    VALUES (s, 'SAT-'||left(s::text,8), 'SAT supplier', 30, true);
  INSERT INTO products(id, sku, name, category_id, retail_price, current_stock, cost_price,
    unit, product_type, is_active, track_inventory, deduct_stock)
    VALUES (p, 'SAT-'||left(p::text,8), 'SAT product', cat, 500, 0, 1000, 'pcs', 'finished', true, true, true);

  PERFORM pg_temp.authenticate_pin(ca);
  INSERT INTO sat VALUES ('s_cashier', (current_setting('request.jwt.claims')::jsonb->>'session_id')::uuid);
  PERFORM pg_temp.authenticate_pin(ba);
  INSERT INTO sat VALUES ('s_buyer', (current_setting('request.jwt.claims')::jsonb->>'session_id')::uuid);
  PERFORM pg_temp.authenticate_pin(oa);
  INSERT INTO sat VALUES ('s_owner', (current_setting('request.jwt.claims')::jsonb->>'session_id')::uuid);

  po := (create_purchase_order_v4(p_supplier_id := s,
    p_items := jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 10, 'unit', 'pcs', 'unit_cost', 1000)),
    p_payment_terms := 'credit', p_vat_rate := 0)->>'po_id')::uuid;

  INSERT INTO accounts(code, name, account_class, account_type, balance_type)
    VALUES ('SAT-'||gen_random_uuid(), 'SAT fixture', 6, 'expense', 'debit') RETURNING id INTO v_acct;
  INSERT INTO expense_categories(code, name, account_id)
    VALUES ('SAT-'||gen_random_uuid(), 'SAT fixture', v_acct) RETURNING id INTO v_ecat;
  v_term := pg_temp.expense_term_fixture(v_ecat, 'SAT fixture');
  INSERT INTO expenses(id, expense_number, category_id, amount, payment_method, description,
    expense_date, created_by, expense_term_id) VALUES
    (e_own,   'SAT-E-'||left(e_own::text,8),   v_ecat, 50000, 'cash', 'SAT own',   CURRENT_DATE, cp, v_term),
    (e_other, 'SAT-E-'||left(e_other::text,8), v_ecat, 70000, 'cash', 'SAT other', CURRENT_DATE, bp, v_term);

  INSERT INTO sat VALUES ('op', op), ('bp', bp), ('cp', cp), ('oa', oa), ('ca', ca), ('po', po),
    ('e_own', e_own), ('e_other', e_other),
    ('c1', gen_random_uuid()), ('c2', gen_random_uuid()), ('c3', gen_random_uuid()), ('c4', gen_random_uuid()),
    ('k1', gen_random_uuid()), ('k2', gen_random_uuid()), ('k3', gen_random_uuid()), ('k4', gen_random_uuid());
END
$fixture$;

-- ─── Droits ──────────────────────────────────────────────────────────────────
SELECT ok(NOT has_table_privilege('authenticated', 'public.staff_assistant_messages', 'SELECT')
  AND NOT has_table_privilege('anon', 'public.staff_assistant_messages', 'SELECT')
  AND NOT has_table_privilege('service_role', 'public.staff_assistant_messages', 'UPDATE')
  AND NOT has_table_privilege('service_role', 'public.staff_assistant_messages', 'DELETE')
  AND NOT has_table_privilege('service_role', 'public.staff_assistant_messages', 'TRUNCATE'),
  'échanges : fermés aux clients, ajout seul même pour service_role');
SELECT ok((SELECT count(*) = 1 AND bool_and(permissive = 'RESTRICTIVE' AND policyname = 'pin_session_required')
             FROM pg_policies WHERE schemaname = 'public' AND tablename = 'staff_assistant_messages'),
  'échanges : une seule policy, restrictive (session PIN), aucune policy permissive');
SELECT ok(NOT has_function_privilege('authenticated', 'public.begin_staff_assistant_turn_v1(uuid,uuid,uuid,text,text,jsonb,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.begin_staff_assistant_turn_v1(uuid,uuid,uuid,text,text,jsonb,text,uuid)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.begin_staff_assistant_turn_v1(uuid,uuid,uuid,text,text,jsonb,text,uuid)', 'EXECUTE'),
  'begin : service_role seulement');
SELECT ok(NOT has_function_privilege('authenticated', 'public.record_staff_assistant_answer_v1(uuid,uuid,text,text,text,jsonb)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.record_staff_assistant_answer_v1(uuid,uuid,text,text,text,jsonb)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.record_staff_assistant_answer_v1(uuid,uuid,text,text,text,jsonb)', 'EXECUTE'),
  'record : service_role seulement');
SELECT ok(NOT has_function_privilege('service_role', 'public._staff_assistant_context_v1(uuid,uuid,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._staff_assistant_context_v1(uuid,uuid,text,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public._staff_assistant_owner_gate_v1()', 'EXECUTE'),
  'contexte et garde internes : fermés à tous les rôles clients');
SELECT ok(has_function_privilege('authenticated', 'public.list_staff_assistant_conversations_v1(integer,timestamptz)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.list_staff_assistant_conversations_v1(integer,timestamptz)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.get_staff_assistant_conversation_v1(uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.get_staff_assistant_conversation_v1(uuid)', 'EXECUTE'),
  'historique : authenticated (garde super admin dans la fonction), jamais anon');

-- ─── Entrées refusées ────────────────────────────────────────────────────────
SELECT throws_ok($q$SELECT pg_temp.turn('s_cashier', 'c1', gen_random_uuid(), '   ')$q$,
  '22023', 'question_invalid', 'begin : question vide refusée');
SELECT throws_ok($q$SELECT pg_temp.turn('s_cashier', 'c1', gen_random_uuid(), repeat('a', 1001))$q$,
  '22023', 'question_invalid', 'begin : question de plus de 1000 caractères refusée');
SELECT throws_ok($q$SELECT pg_temp.turn('s_cashier', 'c1', gen_random_uuid(), 'Q', 'order', 'po')$q$,
  '22023', 'invalid_request', 'begin : type de fiche hors liste refusé');
SELECT throws_ok($q$SELECT public.begin_staff_assistant_turn_v1(pg_temp.v('s_cashier'), pg_temp.v('c1'),
  gen_random_uuid(), 'Q', NULL, jsonb_build_object('x', repeat('a', 4100)), NULL, NULL)$q$,
  '22023', 'invalid_request', 'begin : contexte client trop long refusé');
SELECT throws_ok($q$SELECT public.begin_staff_assistant_turn_v1(gen_random_uuid(), pg_temp.v('c1'),
  gen_random_uuid(), 'Q', NULL, NULL, NULL, NULL)$q$,
  'PT401', 'session_expired', 'begin : session inconnue refusée');

-- ─── Premier tour : contexte du caissier, sans droit de lecture ─────────────
CREATE TEMP TABLE t1 AS SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k1'),
  'Kenapa saya tidak bisa melihat PO ini?', 'purchase_order', 'po') AS r;
SELECT is((SELECT r->>'replay' FROM t1), 'false', 'begin : nouveau tour');
SELECT is((SELECT r#>>'{context,server,me,full_name}' FROM t1), 'SAT cashier', 'contexte : nom de l''employé');
SELECT ok((SELECT NOT (r#>'{context,server,me,permissions}') ? 'purchasing.po.read' FROM t1),
  'contexte : les droits listés suivent les exceptions');
SELECT is((SELECT r#>>'{context,server,open_record,reason}' FROM t1), 'not_permitted',
  'contexte : bon ouvert non résumé sans droit de lecture');
SELECT is((SELECT r#>>'{context,server,open_record,number}' FROM t1), NULL,
  'contexte : aucun champ du bon divulgué sans droit');
SELECT is((SELECT r#>>'{context,client,errors,0}' FROM t1), 'Boom', 'contexte : erreurs affichées conservées');
SELECT is((SELECT jsonb_typeof(r#>'{context,server,recent_actions}') FROM t1), 'array',
  'contexte : actions récentes sous forme de liste');
SELECT is((SELECT jsonb_array_length(r->'history') FROM t1), 0, 'begin : aucun historique au premier tour');
SELECT is((SELECT count(*)::int FROM staff_assistant_messages WHERE conversation_id = pg_temp.v('c1')), 1,
  'begin : la question est enregistrée');

-- ─── Rejeu et réponse ────────────────────────────────────────────────────────
SELECT throws_ok($q$SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k1'), 'Kenapa saya tidak bisa melihat PO ini?')$q$,
  'P0001', 'assistant_busy', 'begin : rejeu immédiat sans réponse refusé (un appel la traite peut-être)');
-- Au-delà du délai d'un appel, la réponse est perdue : la question est reprise.
UPDATE staff_assistant_messages SET created_at = now() - interval '5 minutes'
 WHERE idempotency_key = pg_temp.v('k1');
CREATE TEMP TABLE t1b AS SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k1'),
  'Kenapa saya tidak bisa melihat PO ini?') AS r;
SELECT is((SELECT r->>'message_id' FROM t1b), (SELECT r->>'message_id' FROM t1),
  'begin : rejeu après le délai reprend la même question');
SELECT is((SELECT r->'context' FROM t1b), (SELECT r->'context' FROM t1),
  'begin : la reprise garde le contexte figé à la question');
SELECT is((SELECT count(*)::int FROM staff_assistant_messages WHERE conversation_id = pg_temp.v('c1')), 1,
  'begin : la reprise n''ajoute aucune question');
SELECT throws_ok($q$SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k1'), 'Autre question')$q$,
  '22023', 'assistant_key_conflict', 'begin : même clé, autre question refusée');
SELECT throws_ok($q$SELECT public.record_staff_assistant_answer_v1(pg_temp.v('s_cashier'),
  (SELECT (r->>'message_id')::uuid FROM t1), 'x', 'maybe', NULL, NULL)$q$,
  '22023', 'invalid_request', 'record : issue hors liste refusée');
SELECT throws_ok($q$SELECT public.record_staff_assistant_answer_v1(pg_temp.v('s_buyer'),
  (SELECT (r->>'message_id')::uuid FROM t1), 'x', 'answered', NULL, NULL)$q$,
  '42501', 'permission_denied', 'record : la session d''un autre employé ne répond pas à sa place');
SELECT is((SELECT public.record_staff_assistant_answer_v1(pg_temp.v('s_cashier'),
  (SELECT (r->>'message_id')::uuid FROM t1), 'Jawaban pertama', 'answered', 'pgtap-model',
  jsonb_build_object('input_tokens', 10))->>'replay'), 'false', 'record : réponse enregistrée');
SELECT is((SELECT public.record_staff_assistant_answer_v1(pg_temp.v('s_cashier'),
  (SELECT (r->>'message_id')::uuid FROM t1), 'Autre texte', 'answered', NULL, NULL)->>'answer'),
  'Jawaban pertama', 'record : une seconde réponse rend la première');
SELECT is((SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k1'), 'Kenapa saya tidak bisa melihat PO ini?')->>'answer'),
  'Jawaban pertama', 'begin : rejeu après réponse rend la réponse enregistrée');

-- ─── Deuxième tour : historique relu côté serveur ───────────────────────────
CREATE TEMP TABLE t2 AS SELECT pg_temp.turn('s_cashier', 'c1', pg_temp.v('k2'), 'Lalu saya harus apa?') AS r;
SELECT is((SELECT r#>>'{history,0,answer}' FROM t2), 'Jawaban pertama', 'begin : l''historique porte la réponse précédente');
SELECT is((SELECT public.record_staff_assistant_answer_v1(pg_temp.v('s_cashier'),
  (SELECT (r->>'message_id')::uuid FROM t2), 'unavailable', 'failed', NULL, NULL)->>'outcome'), 'failed',
  'record : échec enregistré');
SELECT is((SELECT jsonb_array_length(pg_temp.turn('s_cashier', 'c1', pg_temp.v('k3'), 'Halo?')->'history')), 1,
  'begin : un tour en échec n''entre pas dans l''historique');
SELECT throws_ok($q$SELECT pg_temp.turn('s_buyer', 'c1', gen_random_uuid(), 'Intrusion')$q$,
  'P0002', 'conversation_not_found', 'begin : la conversation d''un autre employé est introuvable');

-- ─── Fiches ouvertes ─────────────────────────────────────────────────────────
CREATE TEMP TABLE t3 AS SELECT pg_temp.turn('s_buyer', 'c2', gen_random_uuid(), 'Status PO?', 'purchase_order', 'po') AS r;
SELECT is((SELECT r#>>'{context,server,open_record,available}' FROM t3), 'true', 'contexte : bon résumé avec le droit de lecture');
SELECT is((SELECT r#>>'{context,server,open_record,number}' FROM t3),
  (SELECT po_number FROM purchase_orders WHERE id = pg_temp.v('po')), 'contexte : numéro du bon');
SELECT is((SELECT r#>>'{context,server,open_record,invoice_check,verified}' FROM t3), 'false',
  'contexte : état du contrôle de facture (non vérifiée)');
SELECT is((SELECT r#>>'{context,server,open_record,paid_amount}' FROM t3), '0', 'contexte : montant payé');
SELECT is((SELECT pg_temp.turn('s_cashier', 'c3', gen_random_uuid(), 'Expense saya?', 'expense', 'e_own')
  #>>'{context,server,open_record,number}'),
  (SELECT expense_number FROM expenses WHERE id = pg_temp.v('e_own')), 'contexte : sa propre dépense est résumée');
SELECT is((SELECT pg_temp.turn('s_cashier', 'c3', gen_random_uuid(), 'Expense lain?', 'expense', 'e_other')
  #>>'{context,server,open_record,reason}'), 'not_found_or_not_permitted',
  'contexte : la dépense d''autrui ne se devine pas sans droit');
SELECT is((SELECT pg_temp.turn('s_buyer', 'c2', gen_random_uuid(), 'Expense?', 'expense', 'e_own')
  #>>'{context,server,open_record,created_by_you}'), 'false', 'contexte : dépense d''autrui lisible avec le droit');

-- ─── Limites ─────────────────────────────────────────────────────────────────
INSERT INTO staff_assistant_messages(conversation_id, profile_id, session_id, role, content, idempotency_key)
  SELECT pg_temp.v('c4'), pg_temp.v('bp'), pg_temp.v('s_buyer'), 'user', 'q' || g, gen_random_uuid()
    FROM generate_series(1, 20) g;
SELECT throws_ok($q$SELECT pg_temp.turn('s_buyer', 'c4', gen_random_uuid(), 'Encore')$q$,
  'P0001', 'conversation_too_long', 'begin : conversation bornée à vingt questions');
INSERT INTO staff_assistant_messages(conversation_id, profile_id, session_id, role, content, idempotency_key)
  SELECT gen_random_uuid(), pg_temp.v('bp'), pg_temp.v('s_buyer'), 'user', 'q' || g, gen_random_uuid()
    FROM generate_series(1, 80) g;
SELECT throws_ok($q$SELECT pg_temp.turn('s_buyer', 'c2', gen_random_uuid(), 'Encore')$q$,
  'P0001', 'daily_limit_reached', 'begin : cent questions par jour au plus');

-- ─── Historique : super admin seulement ─────────────────────────────────────
SELECT pg_temp.authenticate_pin(pg_temp.v('ca'));
SELECT throws_ok($q$SELECT public.list_staff_assistant_conversations_v1(50, NULL)$q$,
  '42501', 'super_admin_only', 'historique : liste refusée à un employé');
SELECT throws_ok($q$SELECT public.get_staff_assistant_conversation_v1(pg_temp.v('c1'))$q$,
  '42501', 'super_admin_only', 'historique : conversation refusée à un employé');
SELECT pg_temp.authenticate_pin(pg_temp.v('oa'));
CREATE TEMP TABLE l AS SELECT e AS c FROM jsonb_array_elements(public.list_staff_assistant_conversations_v1(100, NULL)) e;
SELECT is((SELECT c->>'questions' FROM l WHERE c->>'conversation_id' = pg_temp.v('c1')::text), '3',
  'historique : nombre de questions de la conversation');
SELECT is((SELECT c->>'author' FROM l WHERE c->>'conversation_id' = pg_temp.v('c1')::text), 'SAT cashier',
  'historique : auteur de la conversation');
SELECT is((SELECT c->>'first_question' FROM l WHERE c->>'conversation_id' = pg_temp.v('c1')::text),
  'Kenapa saya tidak bisa melihat PO ini?', 'historique : première question');
SELECT is((SELECT c->>'failed' FROM l WHERE c->>'conversation_id' = pg_temp.v('c1')::text), '1',
  'historique : échecs comptés');
SELECT is((SELECT public.get_staff_assistant_conversation_v1(pg_temp.v('c1'))#>>'{1,content}'), 'Jawaban pertama',
  'historique : la réponse suit sa question');

SELECT * FROM finish();
ROLLBACK;
