-- supabase/tests/combo_shared_group_options.test.sql
-- 2026-12-10 — combos dont les groupes partagent des options (cas « Morning
-- Delight » : quatre groupes requis 1/1 qui proposent les mêmes viennoiseries).
-- `_resolve_combo_price_v1` affecte chaque pièce à UN seul groupe.
--
-- T1 : 2 groupes 1/1 partagés, deux pièces différentes -> accepté, prix = base + surcharges.
-- T2 : même pièce deux fois -> accepté (deux fois la même viennoiserie).
-- T3 : une seule pièce -> refus combo_group_violation (un groupe reste vide).
-- T4 : trois pièces -> refus combo_group_violation (au-delà des maxima).
-- T5 : affectation qui exige le bon ordre (pièce X seulement dans G2, pièce Y dans G1 et G2) -> accepté.
-- T6 : X deux fois alors que seul G2 la propose -> refus (G2 max 1, G1 vide).
-- T7 : bout en bout, vente caisse complete_order_with_payment_v33 du combo partagé.
-- T8 : non-régression des groupes disjoints : groupe requis vide -> refus.
BEGIN;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
DO $$
DECLARE v_sess UUID;
BEGIN
  SELECT id INTO v_sess FROM pos_sessions
    WHERE opened_by = '00000000-0000-0000-0000-000000000002' AND status = 'open'
    ORDER BY opened_at DESC LIMIT 1;
  IF v_sess IS NULL THEN
    v_sess := '00000000-0000-0000-0000-0000000d1001';
    INSERT INTO pos_sessions (id, opened_by, opening_cash, status)
      VALUES (v_sess, '00000000-0000-0000-0000-000000000002', 0, 'open');
  END IF;
  PERFORM set_config('csg.sess', v_sess::text, false);
END $$;

INSERT INTO products (id, sku, name, category_id, retail_price, product_type, current_stock, track_inventory, combo_base_price) VALUES
  ('00000000-0000-0000-0000-0000000d1c01','CSG-CB1','CSG Shared Combo','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',0,'combo',0,false,60000),
  ('00000000-0000-0000-0000-0000000d1c02','CSG-CB2','CSG Disjoint Combo','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',0,'combo',0,false,40000),
  ('00000000-0000-0000-0000-0000000d1f01','CSG-FA','CSG Pastry A','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f02','CSG-FB','CSG Pastry B','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f03','CSG-FX','CSG Pastry X','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f04','CSG-FD','CSG Drink','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',10000,'finished',100,true,NULL);

-- Combo partagé : G1 = {A, B}, G2 = {A, B, X}, tous deux requis 1/1.
-- Surcharge de B = 5000 dans les deux groupes.
INSERT INTO combo_groups (id, combo_product_id, name, group_type, is_required, min_select, max_select, sort_order) VALUES
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1c01','choice 1','single',true,1,1,0),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1c01','choice 2','single',true,1,1,1),
  ('00000000-0000-0000-0000-0000000d1a03','00000000-0000-0000-0000-0000000d1c02','Pastry','single',true,1,1,0),
  ('00000000-0000-0000-0000-0000000d1a04','00000000-0000-0000-0000-0000000d1c02','Drink','single',true,1,1,1);
INSERT INTO combo_group_options (group_id, component_product_id, surcharge, is_default, sort_order) VALUES
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1f02',5000,false,1),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f02',5000,false,1),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f03',0,false,2),
  ('00000000-0000-0000-0000-0000000d1a03','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a04','00000000-0000-0000-0000-0000000d1f04',0,true,0);

SELECT plan(9);

SELECT is(
  _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1}]'::jsonb)::int,
  65000, 'T1 shared groups, A + B accepted: 60000 base + 5000 surcharge of B');

SELECT is(
  _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb)::int,
  60000, 'T2 same pastry twice fills both shared groups');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb) $q$,
  '23514', NULL, 'T3 one pastry for two required groups -> combo_group_violation');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb) $q$,
  '23514', NULL, 'T4 three pastries for two 1/1 groups -> combo_group_violation');

-- T5 : X n'est option que de G2 ; placé en tête, A doit aller en G1.
SELECT is(
  _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1}]'::jsonb)::int,
  60000, 'T5 assignment found when the first fit is wrong (A -> G1, X -> G2)');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1}]'::jsonb) $q$,
  '23514', NULL, 'T6 X twice, only G2 offers X -> combo_group_violation');

-- T7 : vente caisse bout en bout.
DO $$
DECLARE r jsonb;
BEGIN
  r := complete_order_with_payment_v33(
    p_session_id := current_setting('csg.sess')::uuid,
    p_order_type := 'take_out'::order_type,
    p_items := '[{"product_id":"00000000-0000-0000-0000-0000000d1c01","quantity":1,"unit_price":60000,"modifiers":[],
                  "combo_components":[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
                                      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1}]}]'::jsonb,
    p_payment := '{"method":"cash","amount":65000,"cash_received":65000,"change_given":0}'::jsonb
  );
  PERFORM set_config('csg.order', r->>'order_id', false);
END $$;

SELECT is((SELECT line_total::int FROM order_items WHERE order_id = current_setting('csg.order')::uuid), 65000,
  'T7 cashier sale of a shared-groups combo succeeds and bills 65000');

-- T8 : groupes disjoints, verdict inchangé.
SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c02',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: group "Pastry" requires at least 1 option(s), got 0',
  'T8 disjoint groups: empty required group still named in the refusal');

SELECT is(
  _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c02',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb)::int,
  40000, 'T8b disjoint groups: valid selection unchanged');

SELECT * FROM finish();
ROLLBACK;
