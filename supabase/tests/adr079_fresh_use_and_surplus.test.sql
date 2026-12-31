-- ADR-079 — pièces fraîches utilisées par une production, production datée d'un
-- jour déjà compté, surplus du comptage du soir.
--
-- Acteurs de fixture : un propriétaire, un caissier avec `display.count`.
-- Produits et recettes de fixture. Transaction annulée.
BEGIN;
\ir helpers/pin_session.sql
SELECT no_plan();

CREATE TEMP TABLE _a AS SELECT gen_random_uuid() oa, gen_random_uuid() op, gen_random_uuid() ca, gen_random_uuid() cp;
INSERT INTO auth.users(id,email) SELECT oa, oa||'@adr079.invalid' FROM _a UNION ALL SELECT ca, ca||'@adr079.invalid' FROM _a;
INSERT INTO user_profiles(id,auth_user_id,employee_code,full_name,pin_hash,role_code,is_active)
SELECT op, oa, 'A79-O-'||left(op::text,8), 'adr079 owner', 'invalid-test-hash', 'SUPER_ADMIN', true FROM _a UNION ALL
SELECT cp, ca, 'A79-C-'||left(cp::text,8), 'adr079 cashier', 'invalid-test-hash', 'CASHIER', true FROM _a;
INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
SELECT cp, 'display.count', true, 'adr079 fixture' FROM _a
ON CONFLICT(user_profile_id,permission_code) DO UPDATE SET is_granted=EXCLUDED.is_granted, expires_at=NULL;
CREATE FUNCTION pg_temp.as_owner() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',(SELECT oa FROM _a)::text,true),
         set_config('request.jwt.claims',jsonb_build_object('sub',(SELECT oa FROM _a),'role','authenticated')::text,true);
END $f$;

CREATE TEMP TABLE _p AS SELECT gen_random_uuid() base, gen_random_uuid() almond, gen_random_uuid() cream, gen_random_uuid() plain,
  gen_random_uuid() man, gen_random_uuid() mini, gen_random_uuid() mini2, gen_random_uuid() k1, gen_random_uuid() k2, gen_random_uuid() k3,
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) cat, (SELECT id FROM sections WHERE deleted_at IS NULL LIMIT 1) sec;
INSERT INTO products(id,sku,name,category_id,retail_price,cost_price,current_stock,unit,track_inventory,deduct_stock,is_display_item,display_feed)
SELECT base,'A79-B-'||left(base::text,8),'adr079 croissant',cat,1000,100,100,'pcs',true,true,true,'production'::display_feed FROM _p UNION ALL
SELECT almond,'A79-A-'||left(almond::text,8),'adr079 almond',cat,1000,100,0,'pcs',true,true,true,'production' FROM _p UNION ALL
SELECT cream,'A79-C-'||left(cream::text,8),'adr079 cream',cat,0,10,1000,'g',true,false,false,'production' FROM _p UNION ALL
SELECT plain,'A79-P-'||left(plain::text,8),'adr079 plain',cat,1000,100,0,'pcs',true,true,true,'production' FROM _p UNION ALL
SELECT mini,'A79-N-'||left(mini::text,8),'adr079 mini almond',cat,1000,100,0,'pcs',true,true,true,'production' FROM _p UNION ALL
SELECT mini2,'A79-O-'||left(mini2::text,8),'adr079 mini almond 2',cat,1000,100,0,'pcs',true,true,true,'production' FROM _p UNION ALL
SELECT man,'A79-M-'||left(man::text,8),'adr079 manual',cat,1000,100,0,'pcs',true,true,true,'manual' FROM _p;
INSERT INTO recipes(product_id,material_id,quantity,unit,is_active)
SELECT almond, base, 1, 'pcs', true FROM _p UNION ALL SELECT almond, cream, 10, 'g', true FROM _p UNION ALL
SELECT plain, cream, 10, 'g', true FROM _p UNION ALL
SELECT mini, base, 1, 'pcs', true FROM _p UNION ALL SELECT mini2, base, 1, 'pcs', true FROM _p;
INSERT INTO display_stock(product_id,quantity) SELECT base, 20 FROM _p
ON CONFLICT(product_id) DO UPDATE SET quantity=20;

CREATE FUNCTION pg_temp.ds(p uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT COALESCE((SELECT quantity FROM display_stock WHERE product_id=p),0) $f$;
CREATE FUNCTION pg_temp.gen(p uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT current_stock FROM products WHERE id=p $f$;
-- Lot d'une ligne ; les tables temporaires de la RPC sont retirées avant.
CREATE FUNCTION pg_temp.batch(p_item jsonb, p_key uuid DEFAULT NULL, p_date timestamptz DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $f$ BEGIN
  DROP TABLE IF EXISTS pg_temp._bom_flatten, pg_temp._leaf_consumption, pg_temp._batch_items;
  RETURN public.record_batch_production_v15(jsonb_strip_nulls(jsonb_build_object('section_id',(SELECT sec FROM _p),
    'idempotency_key',COALESCE(p_key,gen_random_uuid()),'production_date',p_date)), jsonb_build_array(p_item));
END $f$;
CREATE FUNCTION pg_temp.line(p uuid, q numeric, f jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_object('product_id',p,'quantity_produced',q) || CASE WHEN f IS NULL THEN '{}' ELSE jsonb_build_object('fresh_qty',f) END $f$;
CREATE FUNCTION pg_temp.pid(r jsonb) RETURNS uuid LANGUAGE sql AS $f$ SELECT (r->'production_records'->0->>'production_id')::uuid $f$;
CREATE TEMP TABLE _r(name text PRIMARY KEY, v jsonb);

SELECT ok(NOT EXISTS (SELECT 1 FROM display_day_closings WHERE business_day=current_date), 'C0 précondition : aujourd''hui n''est pas compté');
SELECT pg_temp.as_owner();

-- ── Pièces fraîches ─────────────────────────────────────────────────────────
INSERT INTO _r SELECT 'fresh', pg_temp.batch(pg_temp.line(almond,14,'9'),k1) FROM _p;
SELECT is(pg_temp.ds(base),11::numeric,'F1 vitrine du produit de base : 20 - 9') FROM _p;
SELECT is(pg_temp.ds(almond),14::numeric,'F2 vitrine des almonds : +14') FROM _p;
SELECT is(pg_temp.gen(base),86::numeric,'F3 stock général : seulement la recette (100 - 14)') FROM _p;
SELECT is((SELECT v->'fresh_uses'->0->>'applied' FROM _r WHERE name='fresh'),'true','F4 la réponse confirme la sortie');
SELECT is((SELECT count(*)::int FROM display_movements WHERE movement_type='production_use' AND quantity=-9
   AND product_id=(SELECT base FROM _p) AND created_by=(SELECT op FROM _a) AND reference_type='production_record'
   AND reference_id=pg_temp.pid((SELECT v FROM _r WHERE name='fresh'))),1,'F5 un mouvement signé, rattaché à la production');
SELECT is((pg_temp.batch(pg_temp.line(almond,14,'9'),k1)->>'idempotent_replay'),'true','F6 même clé : rejeu') FROM _p;
SELECT is(pg_temp.ds(base),11::numeric,'F7 le rejeu ne sort rien de plus') FROM _p;
SELECT is(stock_private.use_fresh_display_pieces_v1(pg_temp.pid((SELECT v FROM _r WHERE name='fresh')),(SELECT op FROM _a),9)->>'applied','true','F8 helper rejoué');
SELECT is(pg_temp.ds(base),11::numeric,'F9 une production ne sort ses pièces qu''une fois') FROM _p;

SELECT lives_ok(format('SELECT revert_production_v6(%L::uuid,%L)',pg_temp.pid((SELECT v FROM _r WHERE name='fresh')),'adr079 revert'),'F10 annulation');
SELECT is(pg_temp.ds(base),20::numeric,'F11 l''annulation rend les pièces fraîches') FROM _p;
SELECT is(pg_temp.ds(almond),0::numeric,'F12 l''annulation retire les almonds') FROM _p;
SELECT is(pg_temp.gen(base),100::numeric,'F13 stock général rétabli par la recette, une seule fois') FROM _p;

SELECT lives_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'0')),'F14 zéro est accepté') FROM _p;
SELECT is(pg_temp.ds(base),20::numeric,'F15 zéro ne sort rien') FROM _p;
SELECT lives_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2)),'F16 champ absent accepté') FROM _p;
SELECT lives_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'2')||'{"quantity_waste":1,"waste_reason":"mis_baked"}'),'F17 fraîches dans la limite') FROM _p;
SELECT lives_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'3')||'{"quantity_waste":1,"waste_reason":"mis_baked"}'),'F18 les ratés comptent dans la limite') FROM _p;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'3')),'P0001','fresh_qty_exceeds_recipe','F19 plus que la recette : refus') FROM _p;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'-1')),'P0001','invalid_fresh_qty','F20 négatif : refus') FROM _p;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'"1"')),'P0001','invalid_fresh_qty','F21 texte : refus') FROM _p;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(almond,2,'0.0001')),'P0001','invalid_fresh_qty','F22 plus de trois décimales : refus') FROM _p;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb)',pg_temp.line(plain,2,'1')),'P0001','fresh_base_not_found','F23 recette sans produit de vitrine : refus') FROM _p;
SELECT is(pg_temp.ds(base),15::numeric,'F24 seules F17 et F18 ont sorti des pièces (20 - 2 - 3)') FROM _p;

-- ── Production datée d'un jour déjà compté (ADR-067) ────────────────────────
INSERT INTO display_day_closings(business_day,revision,recorded_by,recorded_at,idempotency_key,request)
SELECT '2001-03-11',1,(SELECT op FROM _a),'2001-03-11 19:00+08',gen_random_uuid(),'{}'::jsonb;
UPDATE display_stock SET quantity=0 WHERE product_id=(SELECT almond FROM _p);
INSERT INTO _r SELECT 'late', pg_temp.batch(pg_temp.line(almond,5,'4'),k2,'2001-03-11 08:00+08') FROM _p;
SELECT is(pg_temp.ds(almond),0::numeric,'L1 jour déclaré déjà compté : les almonds n''entrent pas en vitrine') FROM _p;
SELECT is(pg_temp.ds(base),15::numeric,'L2 jour déclaré déjà compté : le frais ne sort pas') FROM _p;
SELECT is((SELECT v->'fresh_uses'->0->>'applied' FROM _r WHERE name='late'),'false','L3 la réponse dit que la vitrine n''a pas bougé');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE entity_id=pg_temp.pid((SELECT v FROM _r WHERE name='late'))
   AND ((action='display.production_feed_skipped' AND (payload->>'quantity')::numeric=5)
     OR (action='display.fresh_use_skipped' AND (payload->>'quantity')::numeric=4)) AND actor_id=(SELECT op FROM _a)),2,'L4 deux traces d''audit');

-- Onglet ouvert avant la publication, ou cuisine : la version précédente relaie.
SELECT lives_ok(format('SELECT record_batch_production_v14(%L::jsonb,%L::jsonb)',
  jsonb_build_object('section_id',sec,'idempotency_key',gen_random_uuid(),'production_date','2001-03-11 08:00+08'),
  jsonb_build_array(pg_temp.line(plain,3))),'L5 la version précédente répond encore') FROM _p;
SELECT is(pg_temp.ds(plain),0::numeric,'L6 elle ne verse plus sur un jour déjà compté') FROM _p;

-- Same line, different batch. Even a backdated request cannot adopt the row.
CREATE TEMP TABLE _retry AS SELECT gen_random_uuid() AS line_key, gen_random_uuid() AS batch_key;
INSERT INTO _r SELECT 'original', pg_temp.batch(pg_temp.line(plain,5) ||
  jsonb_build_object('idempotency_key',line_key), batch_key) FROM _p,_retry;
CREATE TEMP TABLE _original AS SELECT pr.*, pg_temp.gen(pr.product_id) AS stock
  FROM production_records pr WHERE pr.id=pg_temp.pid((SELECT v FROM _r WHERE name='original'));
SELECT is(pg_temp.ds(plain),5::numeric,'R1 first feed') FROM _p;
SELECT is(pg_temp.batch(pg_temp.line(plain,5) || jsonb_build_object('idempotency_key',line_key),
  batch_key)->>'idempotent_replay','true','R2 original batch can replay') FROM _p,_retry;
SELECT throws_ok(format('SELECT pg_temp.batch(%L::jsonb,gen_random_uuid(),%L)',
  pg_temp.line(plain,5) || jsonb_build_object('idempotency_key',line_key),'2001-03-11 08:00+08'),
  '22023','production_line_idempotency_conflict','R3 a line cannot change batches') FROM _p,_retry;
SELECT is(pg_temp.ds(plain),5::numeric,'R4 initial display preserved') FROM _p;
SELECT ok(EXISTS(SELECT FROM _original o JOIN production_records pr ON pr.id=o.id
  WHERE pr.batch_id=o.batch_id AND pr.production_date=o.production_date AND pg_temp.gen(pr.product_id)=o.stock),
  'R5 original batch, date and stock preserved');
SELECT is((SELECT count(*)::int FROM display_movements m JOIN _original o ON m.reference_id=o.id
  WHERE reference_type='production_record'),1,'R6 no extra display movement');

-- ── Annulation après un comptage ────────────────────────────────────────────
-- Produit neuf : une annulation du même produit dans la transaction (F10) ferait
-- refuser celle-ci (`already_consumed`).
INSERT INTO _r SELECT 'counted', pg_temp.batch(pg_temp.line(mini,6,'6'),k3) FROM _p;
SELECT is(pg_temp.ds(base),9::numeric,'N1 six pièces fraîches sorties') FROM _p;
INSERT INTO _r SELECT 'uncounted', pg_temp.batch(pg_temp.line(mini2,2,'2')) FROM _p;
CREATE TEMP TABLE _n AS SELECT gen_random_uuid() id;
SELECT ok(EXISTS(SELECT FROM display_movements WHERE reference_type='production_record'
  AND reference_id=pg_temp.pid((SELECT v FROM _r WHERE name='counted'))
  AND movement_type='production_use' AND created_at>transaction_timestamp()),
  'N7 use time follows lock acquisition instead of transaction start');
INSERT INTO display_day_closings(id,business_day,revision,recorded_by,idempotency_key,request)
SELECT id,'2001-03-15',1,(SELECT op FROM _a),gen_random_uuid(),'{}'::jsonb FROM _n;
SELECT ok((SELECT recorded_at>transaction_timestamp() FROM display_day_closings WHERE id=(SELECT id FROM _n)),
  'N8 count stamped on insertion, even inside an older transaction');
SELECT lives_ok(format('SELECT revert_production_v6(%L::uuid,%L)',pg_temp.pid((SELECT v FROM _r WHERE name='uncounted')),'adr079 revert'),'N5 annulation après un comptage sans ce produit');
SELECT is(pg_temp.ds(base),9::numeric,'N6 le comptage n''a pas compté le produit : les pièces reviennent (7 + 2)') FROM _p;
INSERT INTO display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,reference_basis,expected_qty,day_end_rule,count_mode,transfer_qty)
SELECT id,base,9,0,'display',9,'keep'::display_day_end_rule,'required'::display_count_mode,0 FROM _n,_p;
SELECT lives_ok(format('SELECT revert_production_v6(%L::uuid,%L)',pg_temp.pid((SELECT v FROM _r WHERE name='counted')),'adr079 revert'),'N2 annulation après comptage');
SELECT is(pg_temp.ds(base),9::numeric,'N3 le comptage a réglé la vitrine : rien n''est rendu') FROM _p;
SELECT ok(EXISTS(SELECT 1 FROM audit_logs WHERE action='display.fresh_use_return_skipped'
   AND entity_id=pg_temp.pid((SELECT v FROM _r WHERE name='counted'))),'N4 trace d''audit');

-- ── Surplus du comptage (propriétaire seulement) ────────────────────────────
CREATE TEMP TABLE _c AS SELECT gen_random_uuid() c1, gen_random_uuid() c2, '2001-04-12'::date d;
INSERT INTO display_day_closings(id,business_day,revision,recorded_by,idempotency_key,request)
SELECT c1,d,1,(SELECT cp FROM _a),gen_random_uuid(),'{}'::jsonb FROM _c;
INSERT INTO display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,reference_basis,expected_qty,day_end_rule,count_mode,transfer_qty)
SELECT c1,x.id,x.r,0,'display',x.e,'keep'::display_day_end_rule,'required'::display_count_mode,0 FROM _c,_p,
  LATERAL (VALUES (almond,1,-14),(base,9,25),(plain,1.5,1),(man,9,1)) x(id,r,e);

SELECT pg_temp.authenticate_pin((SELECT ca FROM _a));
SELECT throws_ok($q$SELECT controls_display_surplus_v1('2001-04-12')$q$,'P0003','super_admin_only','S1 un caissier avec display.count ne lit pas le surplus');
SELECT ok(NOT COALESCE(get_display_day_closing_v3('2001-04-12')::text,'') ~ (SELECT almond::text FROM _p),'S2 la caisse ne reçoit pas le produit en trop');
SELECT pg_temp.authenticate_pin((SELECT oa FROM _a));
SELECT is((SELECT jsonb_agg(jsonb_build_array(e->'product_id',(e->>'expected_qty')::numeric::int,(e->>'counted_qty')::numeric::int,(e->>'surplus_qty')::numeric::int))
    FROM jsonb_array_elements(controls_display_surplus_v1('2001-04-12')->'rows') e),
  jsonb_build_array(jsonb_build_array((SELECT almond FROM _p),-14,1,15)),
  'S3 seul le produit alimenté par la production, au moins une pièce : 15');
SELECT is(controls_display_surplus_v1('2001-04-11')->>'counted_days','0','S4 un jour non compté le dit');
SELECT is(jsonb_array_length(controls_display_surplus_v1('2001-04-13',true)->'rows'),1,'S5 semaine : la veille de la date est comprise');
SELECT is(jsonb_array_length(controls_display_surplus_v1('2001-04-12',true)->'rows'),0,'S6 semaine : la date choisie est exclue');
SELECT is(jsonb_array_length(controls_display_surplus_v1('2001-04-19',true)->'rows'),1,'S7 semaine : le septième jour avant est compris');
SELECT is(jsonb_array_length(controls_display_surplus_v1('2001-04-20',true)->'rows'),0,'S8 semaine : le huitième jour avant est exclu');
SELECT throws_ok($q$SELECT controls_display_surplus_v1(current_date+1)$q$,'P0003','unavailable','S9 jour futur : refus');
-- Une correction du propriétaire qui efface le surplus retire la ligne.
INSERT INTO display_day_closings(id,business_day,revision,supersedes_id,recorded_by,correction_reason,idempotency_key,request)
SELECT c2,d,2,c1,(SELECT op FROM _a),'adr079 correction',gen_random_uuid(),'{}'::jsonb FROM _c;
SELECT is(controls_display_surplus_v1('2001-04-12')->'rows','[]'::jsonb,'S10 le surplus se lit sur la dernière révision');

-- ── Droits ──────────────────────────────────────────────────────────────────
SELECT ok(NOT has_function_privilege('anon',f,'EXECUTE') AND has_function_privilege('authenticated',f,'EXECUTE'),'G1 droits : '||f)
  FROM unnest(ARRAY['public.record_batch_production_v15(jsonb,jsonb)','public.controls_display_surplus_v1(date,boolean)']) f;
SELECT ok(NOT has_function_privilege('authenticated',f,'EXECUTE') AND NOT has_function_privilege('anon',f,'EXECUTE'),'G2 interne : '||f)
  FROM unnest(ARRAY['stock_private.use_fresh_display_pieces_v1(uuid,uuid,numeric)','stock_private.record_batch_production_v15(jsonb,jsonb)']) f;

SELECT * FROM finish();
ROLLBACK;
