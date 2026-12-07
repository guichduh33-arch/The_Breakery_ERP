-- ADR-058, lot L1a — réglages de vitrine, production → vitrine, gestes de
-- vitrine sans refus de quantité, relais et droits (spécification 058x
-- sections 2, 3, 4, 10 et 11).
--
-- Acteur : EMP000 (SUPER_ADMIN, 00000000-…-001) via les claims JWT.
-- Une seule production réussie par transaction (TEMP TABLE ON COMMIT DROP dans
-- la RPC) : la production, sa relecture idempotente et son annulation portent
-- sur le même enregistrement. Transaction annulée.
BEGIN;
\ir helpers/production_candidate.sql
SELECT plan(36);
SELECT set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-000000000001','role','authenticated')::text, true);
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', true);

-- ── Schéma ──────────────────────────────────────────────────────────────────
SELECT enum_has_labels('public','display_day_end_rule', ARRAY['keep','discard','freeze','delight_reserve'],
  'S1 display_day_end_rule');
SELECT enum_has_labels('public','display_feed', ARRAY['production','manual'], 'S2 display_feed');
SELECT enum_has_labels('public','display_count_mode', ARRAY['required','optional','excluded'], 'S3 display_count_mode');
SELECT ok((SELECT array_agg(e.enumlabel::text) FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid
            WHERE t.typname='display_movement_type')
          @> ARRAY['production_in','count_adjustment','freeze','reserve_transfer'],
  'S4 display_movement_type porte les quatre valeurs neuves');
SELECT ok(NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='display_stock_quantity_check'),
  'S5 la vitrine n''a plus de CHECK quantity >= 0');

CREATE TEMP TABLE _f AS
SELECT gen_random_uuid() AS fed, gen_random_uuid() AS man, gen_random_uuid() AS flour,
       gen_random_uuid() AS plain, gen_random_uuid() AS old,
       (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) AS cat,
       (SELECT id FROM sections WHERE deleted_at IS NULL LIMIT 1) AS sec,
       (SELECT id FROM user_profiles WHERE auth_user_id='00000000-0000-0000-0000-000000000001' AND deleted_at IS NULL) AS prof,
       NULL::uuid AS prod_id, NULL::uuid AS q1, NULL::uuid AS q2, NULL::uuid AS q3;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock, is_display_item)
SELECT fed, 'A58-FED-'||left(fed::text,8), 'adr058 fed', cat, 1000, 'pcs', true, true, 0, true FROM _f;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, current_stock, is_display_item, display_feed)
SELECT man, 'A58-MAN-'||left(man::text,8), 'adr058 manual', cat, 1000, 'pcs', true, 10, true, 'manual' FROM _f;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock)
SELECT flour, 'A58-FLR-'||left(flour::text,8), 'adr058 flour', cat, 0, 'g', true, false, 10000 FROM _f;
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock, is_display_item)
SELECT plain, 'A58-PLN-'||left(plain::text,8), 'adr058 not display', cat, 1000, 'pcs', true, true, 0, false FROM _f;
-- `old` simule une production d'avant ce lot : produite hors vitrine, mise en vitrine ensuite.
INSERT INTO products (id, sku, name, category_id, retail_price, unit, track_inventory, deduct_stock, current_stock, is_display_item)
SELECT old, 'A58-OLD-'||left(old::text,8), 'adr058 pre-feed', cat, 1000, 'pcs', true, true, 0, false FROM _f;
INSERT INTO recipes (product_id, material_id, quantity, unit, is_active)
SELECT x, flour, 50, 'g', true FROM _f, unnest(ARRAY[fed, man, plain, old]) x;

SELECT ok((SELECT display_day_end_rule='keep' AND display_feed='production' AND display_count_mode='required'
                  AND NOT is_delight_combo AND display_max_age_hours IS NULL
             FROM products WHERE id=(SELECT fed FROM _f)),
  'S6 défauts produit : keep, production, required, pas Delight');
SELECT throws_ok(format($q$UPDATE products SET is_delight_combo=true WHERE id=%L$q$, (SELECT fed FROM _f)),
  '23514', NULL, 'S7 is_delight_combo réservé aux combos');
SELECT lives_ok(format($q$UPDATE display_stock SET quantity=-1 WHERE product_id=%L$q$, (SELECT man FROM _f)),
  'S8 la vitrine accepte un solde négatif');
UPDATE display_stock SET quantity=0 WHERE product_id=(SELECT man FROM _f);

-- ── Production → vitrine ───────────────────────────────────────────────────
UPDATE _f SET prod_id=(record_production_v12(p_product_id:=fed, p_quantity_produced:=4, p_section_id:=sec)->>'production_id')::uuid;
SELECT isnt((SELECT prod_id FROM _f), NULL, 'P1 la production renvoie son identifiant');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT fed FROM _f)), 4::numeric,
  'P2 la production alimente la vitrine (+4)');
SELECT is((SELECT count(*)::int FROM display_movements
            WHERE product_id=(SELECT fed FROM _f) AND movement_type='production_in'
              AND reference_type='production_record' AND reference_id=(SELECT prod_id FROM _f) AND quantity=4), 1,
  'P3 un mouvement production_in référencé sur la production');
SELECT is(stock_private.feed_display_from_production_v1((SELECT prod_id FROM _f), (SELECT prof FROM _f)), 0::numeric,
  'P4 une production déjà versée ne l''est pas deux fois');
SELECT throws_ok(format($q$SELECT add_display_stock_v5(%L::uuid, 2, 'x', gen_random_uuid())$q$, (SELECT fed FROM _f)),
  'P0001', 'display_fed_by_production', 'P5 mise en vitrine refusée pour un produit alimenté par la production');
SELECT throws_ok(format($q$SELECT add_display_stock_v4(%L::uuid, 2, 'x', gen_random_uuid())$q$, (SELECT fed FROM _f)),
  'P0001', 'display_fed_by_production', 'P6 le relais v4 suit le même refus');

SELECT lives_ok(format($q$SELECT revert_production_v5(%L::uuid, 'adr058 pgtap revert')$q$, (SELECT prod_id FROM _f)),
  'P7 annulation par le relais v5');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT fed FROM _f)), 0::numeric,
  'P8 l''annulation retire de la vitrine ce que la production y avait versé');
SELECT is((SELECT COALESCE(sum(quantity),0) FROM display_movements
            WHERE reference_type='production_record' AND reference_id=(SELECT prod_id FROM _f)), 0::numeric,
  'P9 le journal de vitrine de la production est soldé');
SELECT is((SELECT (metadata->>'display_reversed')::boolean FROM audit_logs
            WHERE action='production.revert' AND entity_id=(SELECT prod_id FROM _f)), true,
  'P10 la trace d''annulation note le retrait de vitrine');

-- La RPC de production crée ses tables temporaires ON COMMIT DROP sans
-- DROP IF EXISTS : on les retire avant chaque production suivante.
DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption;
UPDATE _f SET q1=(record_production_v12(p_product_id:=man, p_quantity_produced:=2, p_section_id:=sec)->>'production_id')::uuid;
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT man FROM _f)), 0::numeric,
  'Q1 production d''un produit manuel : vitrine inchangée');
SELECT is((SELECT count(*)::int FROM display_movements WHERE reference_id=(SELECT q1 FROM _f)), 0,
  'Q2 production d''un produit manuel : aucun mouvement de vitrine');
DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption;
UPDATE _f SET q2=(record_production_v12(p_product_id:=plain, p_quantity_produced:=3, p_section_id:=sec)->>'production_id')::uuid;
SELECT ok(NOT EXISTS (SELECT 1 FROM display_movements WHERE product_id=(SELECT plain FROM _f))
      AND NOT EXISTS (SELECT 1 FROM display_stock WHERE product_id=(SELECT plain FROM _f)),
  'Q3 production d''un produit hors vitrine : aucun mouvement, aucune ligne de vitrine');
SELECT is((SELECT current_stock FROM products WHERE id=(SELECT plain FROM _f)), 3::numeric,
  'Q4 la production hors vitrine garde son effet sur le stock général');
DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption;
UPDATE _f SET q3=(record_production_v12(p_product_id:=old, p_quantity_produced:=5, p_section_id:=sec)->>'production_id')::uuid;
UPDATE products SET is_display_item=true WHERE id=(SELECT old FROM _f);
UPDATE display_stock SET quantity=5 WHERE product_id=(SELECT old FROM _f);
SELECT lives_ok(format($q$SELECT revert_production_v6(%L::uuid, 'adr058 pgtap revert pre-feed')$q$, (SELECT q3 FROM _f)),
  'Q5 annulation d''une production antérieure au versement');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT old FROM _f)), 5::numeric,
  'Q6 rien n''est retiré de la vitrine');
SELECT is((SELECT (metadata->>'display_reversed')::boolean FROM audit_logs
            WHERE action='production.revert' AND entity_id=(SELECT q3 FROM _f)), false,
  'Q7 la trace d''annulation note l''absence de retrait');

-- ── Gestes de vitrine : produit manuel ────────────────────────────────────
SELECT is((add_display_stock_v5((SELECT man FROM _f), 3, 'mise', gen_random_uuid())->>'new_display_stock')::numeric, 3::numeric,
  'G1 mise en vitrine d''un produit manuel');
SELECT is((return_display_to_kitchen_v5((SELECT man FROM _f), 5, 'retour', gen_random_uuid())->>'new_display_stock')::numeric, -2::numeric,
  'G2 retour en cuisine au-delà de la vitrine : solde négatif');
SELECT is((return_display_to_kitchen_v4((SELECT man FROM _f), 1, 'retour', gen_random_uuid())->>'new_display_stock')::numeric, -3::numeric,
  'G3 le relais v4 du retour passe par la v5');
SELECT is((waste_display_stock_v6((SELECT man FROM _f), 2, 'expired', NULL, gen_random_uuid())->>'display_withdrawal_applied')::boolean, true,
  'G4 perte de vitrine au-delà de la vitrine : acceptée, retrait appliqué');
SELECT is((SELECT quantity FROM display_stock WHERE product_id=(SELECT man FROM _f)), -5::numeric,
  'G5 la perte retire de la vitrine, même sous zéro');
SELECT lives_ok(format($q$SELECT waste_display_stock_v5(%L::uuid, 1, 'expired', NULL, gen_random_uuid())$q$, (SELECT man FROM _f)),
  'G6 le relais v5 de la perte passe par la v6');

-- ── Fonctions supprimées, relais et droits ─────────────────────────────────
SELECT ok(to_regprocedure('stock_private.add_display_stock_v2(uuid,numeric,text,uuid)') IS NULL
      AND to_regprocedure('stock_private.return_display_to_kitchen_v2(uuid,numeric,text,uuid)') IS NULL
      AND (SELECT prosrc FROM pg_proc WHERE oid='public._record_sale_stock_v1(uuid,numeric,uuid,uuid,text,movement_type,text,text,boolean)'::regprocedure)
          LIKE '%\_record\_sale\_stock\_v2(%''display'', false)%',
  'D1 anciennes fonctions privées supprimées ; le helper v1 est un shim vers la v2 (vitrine, sans rejeu)');
SELECT is((SELECT array_agg(p.proname::text ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname IN ('public','stock_private','pos_deferred_private') AND p.prokind='f'
              AND p.proname <> '_record_sale_stock_v1' AND p.prosrc LIKE '%\_record\_sale\_stock\_v1(%'),
  ARRAY['apply_historical_import_v5','update_b2b_pickup_v4'],
  'D2 seules les deux RPC publiées non réécrites appellent encore le shim');
SELECT ok(
  NOT has_function_privilege('anon','public.add_display_stock_v5(uuid,numeric,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.return_display_to_kitchen_v5(uuid,numeric,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.waste_display_stock_v6(uuid,numeric,public.waste_reason,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.submit_stock_declaration_v4(text,uuid,numeric,text,uuid,public.waste_reason)','EXECUTE')
  AND NOT has_function_privilege('anon','public.revert_production_v6(uuid,text)','EXECUTE'),
  'D3 anon n''exécute aucune version neuve');
SELECT ok(
  has_function_privilege('authenticated','public.add_display_stock_v5(uuid,numeric,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.return_display_to_kitchen_v5(uuid,numeric,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.waste_display_stock_v6(uuid,numeric,public.waste_reason,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.submit_stock_declaration_v4(text,uuid,numeric,text,uuid,public.waste_reason)','EXECUTE')
  AND has_function_privilege('authenticated','public.revert_production_v6(uuid,text)','EXECUTE'),
  'D4 authenticated exécute les versions neuves publiées');
SELECT ok(
  NOT has_function_privilege('authenticated','stock_private.feed_display_from_production_v1(uuid,uuid,boolean)','EXECUTE')
  AND NOT has_function_privilege('authenticated','stock_private.add_display_stock_v3(uuid,numeric,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('authenticated','stock_private.return_display_to_kitchen_v3(uuid,numeric,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','stock_private.feed_display_from_production_v1(uuid,uuid,boolean)','EXECUTE'),
  'D5 les fonctions privées neuves restent fermées');

SELECT * FROM finish();
ROLLBACK;
