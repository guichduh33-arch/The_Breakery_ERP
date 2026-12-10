-- supabase/tests/combo_shared_group_options.test.sql
-- 2026-12-10 — combos dont les groupes partagent des options (cas « Morning
-- Delight » : quatre groupes requis 1/1 qui proposent les mêmes viennoiseries).
-- `_resolve_combo_price_v1` affecte chaque pièce à UN seul groupe, via
-- `_combo_groups_assignable_v1`.
--
-- Combo S (partagé) : G1 = {A, B}, G2 = {A, B, X}, requis 1/1. Surcharge B = 5000.
-- Combo D (disjoint) : Pastry = {A}, Drink = {D}, requis 1/1.
-- Combo R (retour arrière) : G1 = {A, Y}, G2 = {A}, requis 1/1.
-- Combo M (bornes) : G1 = {A, B} min 2 max 3, G2 = {A, D} optionnel min 0 max 1.
-- Combo Z : aucun groupe.
--
-- T1  S : A + B accepté, prix = base + surcharge de B.
-- T2  S : A deux fois accepté (deux fois la même viennoiserie).
-- T3  S : une seule pièce -> refus (une pièce ne remplit plus deux groupes).
-- T4  S : trois pièces -> refus, message de la borne des maxima.
-- T5  S : A + X accepté (X n'est option que de G2).
-- T6  S : X deux fois -> refus nommant « choice 1 » (aucune pièce ne le sert).
-- T7  S : vente caisse bout en bout (complete_order_with_payment_v33).
-- T8  D : groupe requis vide -> refus nommant « Pastry » (message inchangé).
-- T9  D : sélection valide inchangée.
-- T10 R : [A, Y] accepté — exige de NE PAS mettre A dans G1 (un glouton échoue).
-- T11 R : [Y, Y] -> refus.
-- T12 M : [A, A, B] accepté (trois en G1, G2 optionnel vide).
-- T13 M : [A, B, A, D] accepté (trois en G1, D en G2).
-- T14 M : [A, D] -> refus (G1 n'atteint pas son minimum de 2).
-- T15 M : [D] -> refus nommant G1 (« requires at least 2 option(s), got 0 »).
-- T16 Z : panier vide accepté, prix de base.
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
  ('00000000-0000-0000-0000-0000000d1c03','CSG-CB3','CSG Backtrack Combo','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',0,'combo',0,false,30000),
  ('00000000-0000-0000-0000-0000000d1c04','CSG-CB4','CSG Bounds Combo','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',0,'combo',0,false,50000),
  ('00000000-0000-0000-0000-0000000d1c05','CSG-CB5','CSG Empty Combo','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',0,'combo',0,false,10000),
  ('00000000-0000-0000-0000-0000000d1f01','CSG-FA','CSG Pastry A','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f02','CSG-FB','CSG Pastry B','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f03','CSG-FX','CSG Pastry X','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f04','CSG-FD','CSG Drink','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',10000,'finished',100,true,NULL),
  ('00000000-0000-0000-0000-0000000d1f05','CSG-FY','CSG Pastry Y','9c751b3c-2cbf-49a9-a442-cc6a4b5ffc4a',20000,'finished',100,true,NULL);

INSERT INTO combo_groups (id, combo_product_id, name, group_type, is_required, min_select, max_select, sort_order) VALUES
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1c01','choice 1','single',true,1,1,0),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1c01','choice 2','single',true,1,1,1),
  ('00000000-0000-0000-0000-0000000d1a03','00000000-0000-0000-0000-0000000d1c02','Pastry','single',true,1,1,0),
  ('00000000-0000-0000-0000-0000000d1a04','00000000-0000-0000-0000-0000000d1c02','Drink','single',true,1,1,1),
  ('00000000-0000-0000-0000-0000000d1a05','00000000-0000-0000-0000-0000000d1c03','R1','single',true,1,1,0),
  ('00000000-0000-0000-0000-0000000d1a06','00000000-0000-0000-0000-0000000d1c03','R2','single',true,1,1,1),
  ('00000000-0000-0000-0000-0000000d1a07','00000000-0000-0000-0000-0000000d1c04','M1','multi',true,2,3,0),
  ('00000000-0000-0000-0000-0000000d1a08','00000000-0000-0000-0000-0000000d1c04','M2','single',false,0,1,1);
INSERT INTO combo_group_options (group_id, component_product_id, surcharge, is_default, sort_order) VALUES
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a01','00000000-0000-0000-0000-0000000d1f02',5000,false,1),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f02',5000,false,1),
  ('00000000-0000-0000-0000-0000000d1a02','00000000-0000-0000-0000-0000000d1f03',0,false,2),
  ('00000000-0000-0000-0000-0000000d1a03','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a04','00000000-0000-0000-0000-0000000d1f04',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a05','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a05','00000000-0000-0000-0000-0000000d1f05',0,false,1),
  ('00000000-0000-0000-0000-0000000d1a06','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a07','00000000-0000-0000-0000-0000000d1f01',0,true,0),
  ('00000000-0000-0000-0000-0000000d1a07','00000000-0000-0000-0000-0000000d1f02',0,false,1),
  ('00000000-0000-0000-0000-0000000d1a08','00000000-0000-0000-0000-0000000d1f01',0,false,0),
  ('00000000-0000-0000-0000-0000000d1a08','00000000-0000-0000-0000-0000000d1f04',0,false,1);

SELECT plan(16);

-- Combo S (partagé)
SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1}]'::jsonb)::int,
  65000, 'T1 shared groups, A + B accepted: 60000 base + 5000 surcharge of B');

SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb)::int,
  60000, 'T2 same pastry twice fills both shared groups');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: the selected options cannot fill the combo groups within their limits',
  'T3 one pastry no longer fills two required groups');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: 3 option(s) selected, the combo groups allow at most 2',
  'T4 three pastries for two 1/1 groups -> bound of the maxima');

SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1}]'::jsonb)::int,
  60000, 'T5 A + X accepted (X only in choice 2)');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c01',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f03","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: group "choice 1" requires at least 1 option(s), got 0',
  'T6 X twice: choice 1 cannot be served and is named');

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

-- Combo D (disjoint) : verdicts inchangés.
SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c02',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: group "Pastry" requires at least 1 option(s), got 0',
  'T8 disjoint groups: empty required group still named in the refusal');

SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c02',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb)::int,
  40000, 'T9 disjoint groups: valid selection unchanged');

-- Combo R : seul un choix non glouton passe.
SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c03',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f05","quantity":1}]'::jsonb)::int,
  30000, 'T10 [A, Y] accepted: A must go to R2, Y to R1 (first-fit would fail)');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c03',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f05","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f05","quantity":1}]'::jsonb) $q$,
  '23514', NULL, 'T11 [Y, Y] refused (R2 only takes A)');

-- Combo M : minimum > 1, maximum > 1, groupe optionnel.
SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c04',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1}]'::jsonb)::int,
  50000, 'T12 [A, A, B] accepted: three in M1, optional M2 left empty');

SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c04',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f02","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb)::int,
  50000, 'T13 [A, B, A, D] accepted: three in M1, D in M2');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c04',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f01","quantity":1},
      {"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb) $q$,
  '23514', NULL, 'T14 [A, D] refused: M1 needs two pieces');

SELECT throws_ok($q$ SELECT _resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c04',
    '[{"product_id":"00000000-0000-0000-0000-0000000d1f04","quantity":1}]'::jsonb) $q$,
  '23514', 'combo_group_violation: group "M1" requires at least 2 option(s), got 0',
  'T15 [D] refused, M1 named');

-- Combo Z : aucun groupe.
SELECT is(_resolve_combo_price_v1('00000000-0000-0000-0000-0000000d1c05', '[]'::jsonb)::int,
  10000, 'T16 combo without groups, empty selection: base price');

SELECT * FROM finish();
ROLLBACK;
