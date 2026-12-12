-- pgtap:exclusive
-- (écrit des lignes partagées : products, business_config ; à lancer seul)
--
-- ADR-058, lot L1b — comptage de vitrine neuf, remarques, correction par
-- différence et lectures sans quantité (spécification 058x sections 6, 9, 10
-- et 11). Depuis l'ADR-068, le comptage (v4) ne déclare plus de perte
-- automatique pour `keep` (âge maximal) ni `discard` : seule l'expiration
-- des réserves Delight reste automatique. Les relais v3 sont vérifiés.
--
-- Acteurs de fixture : un propriétaire (SUPER_ADMIN), un caissier qui détient
-- `display.count`, et un caissier à qui ce droit est retiré. Les produits de
-- vitrine existants passent en `optional` dans la transaction pour que seuls
-- les produits de fixture soient dus. Interrupteur allumé par le réglage de
-- transaction que pose le geste d'activation. Tout disparaît avec le ROLLBACK.
BEGIN;
\ir helpers/pin_session.sql
SELECT no_plan();

CREATE TEMP TABLE _a AS SELECT gen_random_uuid() oa, gen_random_uuid() op, gen_random_uuid() ca, gen_random_uuid() cp,
  gen_random_uuid() xa, gen_random_uuid() xp;
INSERT INTO auth.users(id,email) SELECT oa, oa||'@adr058-count.invalid' FROM _a UNION ALL SELECT ca, ca||'@adr058-count.invalid' FROM _a
  UNION ALL SELECT xa, xa||'@adr058-count.invalid' FROM _a;
INSERT INTO user_profiles(id,auth_user_id,employee_code,full_name,pin_hash,role_code,is_active)
SELECT op, oa, 'A58C-O-'||left(op::text,8), 'adr058 count owner', 'invalid-test-hash', 'SUPER_ADMIN', true FROM _a UNION ALL
SELECT cp, ca, 'A58C-C-'||left(cp::text,8), 'adr058 count cashier', 'invalid-test-hash', 'CASHIER', true FROM _a UNION ALL
SELECT xp, xa, 'A58C-X-'||left(xp::text,8), 'adr058 count no right', 'invalid-test-hash', 'CASHIER', true FROM _a;
INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
SELECT cp, code, true, 'adr058 count fixture' FROM _a, (VALUES ('display.count'),('display.read')) v(code)
ON CONFLICT(user_profile_id,permission_code) DO UPDATE SET is_granted=true, expires_at=NULL;
INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
SELECT xp, 'display.count', false, 'adr058 count fixture' FROM _a
ON CONFLICT(user_profile_id,permission_code) DO UPDATE SET is_granted=false, expires_at=NULL;

CREATE FUNCTION pg_temp.as_owner() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',(SELECT oa FROM _a)::text,true),
         set_config('request.jwt.claims',jsonb_build_object('sub',(SELECT oa FROM _a),'role','authenticated')::text,true);
END $f$;
CREATE FUNCTION pg_temp.as_cashier() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM pg_temp.authenticate_pin((SELECT ca FROM _a));
END $f$;
-- Le caissier sans session PIN (jeton simple).
CREATE FUNCTION pg_temp.as_cashier_no_pin() RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',(SELECT ca FROM _a)::text,true),
         set_config('request.jwt.claims',jsonb_build_object('sub',(SELECT ca FROM _a),'role','authenticated')::text,true);
END $f$;
CREATE FUNCTION pg_temp.switch(p_on boolean) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('breakery.display_count_activation','on',true);
  UPDATE business_config SET display_count_blocks_close=p_on;
  PERFORM set_config('breakery.display_count_activation','',true);
END $f$;

UPDATE products SET display_count_mode='optional' WHERE is_display_item AND display_count_mode='required';
CREATE TEMP TABLE _p AS SELECT gen_random_uuid() pk, gen_random_uuid() pd, gen_random_uuid() pf, gen_random_uuid() pr,
  gen_random_uuid() po, gen_random_uuid() px, gen_random_uuid() pq, gen_random_uuid() pn,
  gen_random_uuid() k1, gen_random_uuid() k2, gen_random_uuid() k3, gen_random_uuid() k4, gen_random_uuid() k5,
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) cat;
INSERT INTO products(id,sku,name,category_id,retail_price,cost_price,current_stock,unit,track_inventory,is_active,
  is_display_item,display_day_end_rule,display_count_mode,display_max_age_hours)
SELECT pk,'A58C-K-'||left(pk::text,8),'adr058 count keep',cat,10000,1000,100,'pcs',true,true,true,'keep'::display_day_end_rule,'required'::display_count_mode,24 FROM _p UNION ALL
SELECT pd,'A58C-D-'||left(pd::text,8),'adr058 count discard',cat,10000,1000,100,'pcs',true,true,true,'discard','required',NULL FROM _p UNION ALL
SELECT pf,'A58C-F-'||left(pf::text,8),'adr058 count freeze',cat,10000,1000,100,'pcs',true,true,true,'freeze','required',NULL FROM _p UNION ALL
SELECT pr,'A58C-R-'||left(pr::text,8),'adr058 count delight',cat,10000,1000,100,'pcs',true,true,true,'delight_reserve','required',NULL FROM _p UNION ALL
SELECT po,'A58C-O-'||left(po::text,8),'adr058 count optional',cat,10000,1000,100,'pcs',true,true,true,'keep','optional',NULL FROM _p UNION ALL
SELECT px,'A58C-X-'||left(px::text,8),'adr058 count excluded',cat,10000,1000,100,'pcs',true,true,true,'keep','excluded',NULL FROM _p UNION ALL
SELECT pq,'A58C-Q-'||left(pq::text,8),'adr058 count optional discard',cat,10000,1000,100,'pcs',true,true,true,'discard','optional',12 FROM _p UNION ALL
SELECT pn,'A58C-N-'||left(pn::text,8),'adr058 count negative',cat,10000,1000,100,'pcs',true,true,true,'keep','required',NULL FROM _p;
-- pn : vitrine négative (vendu avant la production enregistrée).
INSERT INTO display_stock(product_id,quantity) SELECT x.id, x.q FROM _p,
  LATERAL (VALUES (pk,10),(pd,10),(pf,4),(pr,7),(po,9),(px,2),(pq,3),(pn,-2)) x(id,q)
ON CONFLICT(product_id) DO UPDATE SET quantity=EXCLUDED.quantity;
-- Entrée récente du produit à durée : 3 pièces de moins de 24 h.
INSERT INTO display_movements(product_id,movement_type,quantity,reason,created_by)
SELECT pk,'stock_in',3,'adr058 fresh entry',(SELECT op FROM _a) FROM _p;
-- Réserves Delight : une d'un jour sans comptage (veille), une du jour compté.
INSERT INTO display_delight_reserve(business_day,product_id,quantity_in,quantity_sold)
SELECT current_date-1, pr, 3, 1 FROM _p UNION ALL SELECT current_date, pr, 4, 0 FROM _p;

CREATE FUNCTION pg_temp.items(p_extra jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_array(
    jsonb_build_object('product_id',pk,'remaining_qty',5), jsonb_build_object('product_id',pd,'remaining_qty',6),
    jsonb_build_object('product_id',pf,'remaining_qty',4), jsonb_build_object('product_id',pr,'remaining_qty',5),
    jsonb_build_object('product_id',pq,'remaining_qty',3), jsonb_build_object('product_id',pn,'remaining_qty',3)) || p_extra FROM _p
$f$;
CREATE FUNCTION pg_temp.ds(p uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT quantity FROM display_stock WHERE product_id=p $f$;
CREATE FUNCTION pg_temp.rev(n int) RETURNS uuid LANGUAGE sql AS $f$
  SELECT id FROM display_day_closings WHERE business_day=current_date AND revision=n $f$;
-- Mouvements d'une révision pour un produit : {type: quantité}.
CREATE FUNCTION pg_temp.mv(p uuid, n int) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT COALESCE(jsonb_object_agg(movement_type, quantity), '{}'::jsonb) FROM display_movements
   WHERE product_id=p AND reference_type='display_day_closing' AND reference_id=pg_temp.rev(n) $f$;
CREATE TEMP TABLE _r(name text PRIMARY KEY, v jsonb);

-- ── Interrupteur et relais ─────────────────────────────────────────────────
SELECT pg_temp.switch(false);
SELECT pg_temp.as_cashier();
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',pg_temp.items(),(SELECT k1 FROM _p)),
  'P0001','display_count_not_active','C1 interrupteur éteint : le comptage neuf refuse');
SELECT pg_temp.switch(true);
SELECT throws_ok(format('SELECT submit_display_day_closing_v2(current_date,%L::jsonb,%L::uuid)',pg_temp.items(),(SELECT k1 FROM _p)),
  'P0001','pos_update_required','C2 interrupteur allumé : l''ancien comptage demande la mise à jour de la caisse');
SELECT throws_ok($q$UPDATE business_config SET display_count_blocks_close=false$q$,
  'P0003','display_count_switch_requires_activation','C3 l''interrupteur ne change pas par une écriture directe');
SELECT throws_ok($q$INSERT INTO business_config(display_count_blocks_close) VALUES (true)$q$,
  'P0003','display_count_switch_requires_activation','C3b une ligne de réglages ne naît pas interrupteur allumé');

-- ── Droits d'appel : session PIN et `display.count` exigés ─────────────────
SELECT pg_temp.as_cashier_no_pin();
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',pg_temp.items(),(SELECT k1 FROM _p)),
  'P0003','permission_denied: display.count','C3c comptage sans session PIN : refus');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pk FROM _p),'waste_reason','damaged','note','Dropped')),(SELECT k2 FROM _p)),
  'P0003','permission_denied: display.count','C3d remarques sans session PIN : refus');
SELECT throws_ok('SELECT get_display_day_closing_v3(current_date)',
  'P0003','permission_denied: display.count','C3e lecture du comptage sans session PIN : refus');
SELECT pg_temp.authenticate_pin((SELECT xa FROM _a));
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',pg_temp.items(),(SELECT k1 FROM _p)),
  'P0003','permission_denied: display.count','C3f comptage sans display.count : refus');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pk FROM _p),'waste_reason','damaged','note','Dropped')),(SELECT k2 FROM _p)),
  'P0003','permission_denied: display.count','C3g remarques sans display.count : refus');
SELECT throws_ok('SELECT get_display_day_closing_v3(current_date)',
  'P0003','permission_denied: display.count','C3h lecture du comptage sans display.count : refus');
SELECT pg_temp.as_cashier();

-- ── Aucune quantité avant l'envoi ──────────────────────────────────────────
SELECT ok(get_display_day_closing_v3(current_date) IS NULL, 'C4 avant l''envoi, la lecture du comptage ne rend rien');
SELECT ok((SELECT e->'display_stock'->>'quantity' IS NULL AND (e->>'is_sellable')::boolean
   FROM jsonb_array_elements(get_operational_products_v4()) e WHERE (e->>'id')::uuid=(SELECT pk FROM _p)),
  'C5 caisse : quantité de vitrine masquée, produit de vitrine vendable');
SELECT pg_temp.as_owner();
SELECT is((SELECT (e->'display_stock'->>'quantity')::numeric
   FROM jsonb_array_elements(get_operational_products_v4()) e WHERE (e->>'id')::uuid=(SELECT pk FROM _p)),
  10::numeric, 'C6 propriétaire : quantité de vitrine visible');
SELECT pg_temp.as_cashier();

-- ── Refus de forme ─────────────────────────────────────────────────────────
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pk FROM _p),'remaining_qty',5,'waste_qty',1)),(SELECT k1 FROM _p)),
  '22023','waste_not_counted_here','C7 une perte ne se saisit pas au comptage');
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',
  pg_temp.items()-2,(SELECT k1 FROM _p)),'22023','display_count_incomplete','C8 un produit dû manquant refuse le comptage');
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',
  pg_temp.items(jsonb_build_array(jsonb_build_object('product_id',(SELECT px FROM _p),'remaining_qty',2))),(SELECT k1 FROM _p)),
  '22023','display_count_excluded','C9 un produit exclu est refusé');

-- ── Envoi ──────────────────────────────────────────────────────────────────
INSERT INTO _r SELECT 'submit', submit_display_day_closing_v4(current_date, pg_temp.items(), k1) FROM _p;
SELECT ok(NOT ((SELECT v FROM _r WHERE name='submit')::text ~ '"(expected_qty|remaining_qty|quantity|variance)"'),
  'C10 la réponse ne rend ni référence, ni reste, ni écart');
SELECT is((SELECT jsonb_object_agg(e->>'product_id',(e->>'missing_qty')::numeric) FROM _r, jsonb_array_elements(v->'items') e WHERE name='submit'),
  (SELECT jsonb_build_object(pk,5,pd,4,pr,2,pf,0) - pf::text FROM _p),'C11 pièces manquantes rendues après l''envoi (keep 5, discard 4, Delight 2)');
SELECT is((SELECT (v->>'complete')::boolean FROM _r WHERE name='submit'), false, 'C12 remarques dues : comptage incomplet');
SELECT is((submit_display_day_closing_v3(current_date, pg_temp.items(), k1)->>'idempotent_replay')::boolean, true,
  'C13 rejeu de la même clé, par le relais v3') FROM _p;
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',
  pg_temp.items(jsonb_build_array(jsonb_build_object('product_id',(SELECT po FROM _p),'remaining_qty',9))),(SELECT k1 FROM _p)),
  '22023','idempotency_conflict','C13b même clé, autre contenu : conflit');
SELECT throws_ok(format('SELECT submit_display_day_closing_v4(current_date,%L::jsonb,%L::uuid)',pg_temp.items(),(SELECT k2 FROM _p)),
  '23505','display_day_already_submitted','C14 un seul comptage par jour métier');

-- ── Sorties de règle et un seul retrait ────────────────────────────────────
SELECT is(pg_temp.ds(pk), 5::numeric, 'C15 keep à durée (ADR-068) : les 5 comptées restent en vitrine, aucune perte') FROM _p;
SELECT is(pg_temp.ds(pd), 6::numeric, 'C16 discard (ADR-068) : les 6 comptées restent en vitrine') FROM _p;
SELECT is(pg_temp.ds(pf), 0::numeric, 'C17 freeze : vitrine vidée') FROM _p;
SELECT is(pg_temp.ds(pr), 0::numeric, 'C18 Delight : vitrine vidée') FROM _p;
SELECT is(pg_temp.ds(po), 9::numeric, 'C19 optional non compté : intact') FROM _p;
SELECT is((SELECT sum(quantity) FROM display_movements WHERE product_id=(SELECT pd FROM _p) AND movement_type IN ('count_adjustment','waste')),
  -4::numeric, 'C20 discard : remise au réel -4, sans perte');
SELECT is((SELECT count(*) FROM display_movements WHERE product_id=(SELECT pd FROM _p) AND movement_type='waste'), 0::bigint,
  'C21 discard : aucun mouvement de perte');
SELECT ok(NOT EXISTS(SELECT 1 FROM stock_declarations WHERE product_id=(SELECT pd FROM _p)),
  'C22 discard : aucune déclaration de perte automatique');
SELECT ok(NOT EXISTS(SELECT 1 FROM stock_declarations WHERE product_id=(SELECT pk FROM _p)),
  'C23 keep à durée : aucune déclaration expired');
SELECT ok((SELECT bool_and(waste_qty=0 AND waste_declaration_id IS NULL AND waste_reason IS NULL)
   FROM display_day_closing_items WHERE closing_id=pg_temp.rev(1)), 'C23b aucune ligne du comptage ne porte de perte') FROM _p;
SELECT is((SELECT (request->>'version')::int FROM display_day_closings WHERE id=pg_temp.rev(1)), 4, 'C23c comptage enregistré en version 4');
SELECT is((SELECT quantity FROM display_movements WHERE product_id=(SELECT pf FROM _p) AND movement_type='freeze'), -4::numeric,
  'C24 freeze : mouvement de sortie -4');
SELECT is((SELECT quantity_in FROM display_delight_reserve WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p)),
  5::numeric, 'C25 Delight : le reste part dans la réserve du lendemain');
SELECT is((SELECT quantity FROM display_movements WHERE product_id=(SELECT pr FROM _p) AND movement_type='reserve_transfer'), -5::numeric,
  'C26 Delight : mouvement reserve_transfer -5');
SELECT ok((SELECT expected_qty=10 AND remaining_qty=5 AND reference_basis='display' AND day_end_rule='keep' AND count_mode='required'
   FROM display_day_closing_items WHERE product_id=(SELECT pk FROM _p)), 'C27 la ligne garde référence, reste, règle et mode');
SELECT ok(pg_temp.ds(pq)=3 AND pg_temp.mv(pq,1)='{}'::jsonb
   AND NOT EXISTS(SELECT 1 FROM stock_declarations WHERE product_id=pq), 'C27b optional compté (règle discard) : aucune sortie de règle') FROM _p;
SELECT ok(pg_temp.ds(pn)=3 AND pg_temp.mv(pn,1)='{"count_adjustment": 5}'::jsonb,
  'C27c référence négative : remise au réel +5 (de -2 à 3)') FROM _p;

-- ── Expiration des réserves ≤ jour compté ─────────────────────────────────
SELECT is((SELECT quantity_expired FROM display_delight_reserve WHERE business_day=current_date-1 AND product_id=(SELECT pr FROM _p)),
  2::numeric, 'C28 réserve d''un jour sans comptage : le non-vendu expire');
SELECT is((SELECT quantity_expired FROM display_delight_reserve WHERE business_day=current_date AND product_id=(SELECT pr FROM _p)),
  4::numeric, 'C29 réserve du jour compté : expirée');
SELECT is((SELECT quantity_expired FROM display_delight_reserve WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p)),
  0::numeric, 'C30 réserve du lendemain : intacte');
SELECT is((SELECT count(*) FROM stock_declarations WHERE product_id=(SELECT pr FROM _p) AND operation='display_waste'
   AND waste_reason='expired' AND display_withdrawal_applied), 2::bigint, 'C31 deux déclarations d''expiration, sans retrait de vitrine');
SELECT ok((SELECT bool_and(source='delight_reserve_expiry') FROM stock_declarations WHERE product_id=(SELECT pr FROM _p)
   AND operation='display_waste' AND waste_reason='expired'), 'C31b ADR-069 : l''expiration Delight porte sa source automatique');
SELECT is((SELECT sum(quantity) FROM display_movements WHERE product_id=(SELECT pr FROM _p) AND reference_type='delight_reserve'
   AND movement_type='waste'), -6::numeric, 'C32 expiration tracée sur la réserve');

-- ── Remarques ──────────────────────────────────────────────────────────────
INSERT INTO _r SELECT 'due', get_display_day_closing_v3(current_date);
SELECT ok((SELECT NOT (v ? 'items') AND jsonb_array_length(v->'remarks_due')=3 AND NOT (v::text ~ '"(expected_qty|remaining_qty)"')
   FROM _r WHERE name='due'), 'C33 caisse : seulement les produits dus (keep, discard, Delight) et leurs manquants');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pf FROM _p),'waste_reason','damaged','note','Dropped')),(SELECT k2 FROM _p)),
  '22023','remark_not_due','C34 une remarque sur un produit sans manque est refusée');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pn FROM _p),'waste_reason','damaged','note','Dropped')),(SELECT k2 FROM _p)),
  '22023','remark_not_due','C34b référence négative : aucune remarque due');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pk FROM _p),'waste_reason','stolen','note','Missing')),(SELECT k2 FROM _p)),
  '22023','invalid_display_remark','C35 un motif hors liste est refusé');
CREATE FUNCTION pg_temp.rem() RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_array(jsonb_build_object('product_id',pk,'waste_reason','damaged','note','Dropped on the floor'),
    jsonb_build_object('product_id',pd,'waste_reason','tasting','note','Given to taste')) FROM _p
$f$;
INSERT INTO _r SELECT 'rem', submit_display_count_remarks_v1(current_date, pg_temp.rem(), k2) FROM _p;
SELECT ok((SELECT (v->>'recorded')::int=2 AND NOT (v->>'complete')::boolean FROM _r WHERE name='rem'),
  'C36 deux remarques enregistrées, une reste due');
SELECT ok((SELECT (r->>'idempotent_replay')::boolean AND (r->>'recorded')::int=2
   FROM (SELECT submit_display_count_remarks_v1(current_date, pg_temp.rem(), k2) r FROM _p) x), 'C37 rejeu des remarques');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  pg_temp.rem()-1,(SELECT k2 FROM _p)),'22023','idempotency_conflict','C37b même clé, autres remarques : conflit');
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pk FROM _p),'waste_reason','other','note','Again')),(SELECT k3 FROM _p)),
  '23505','remark_already_recorded','C38 une seule remarque par produit');
SELECT ok((SELECT count(*)=1 AND bool_and(quantity=5 AND waste_reason='damaged' AND display_withdrawal_applied) FROM stock_declarations
   WHERE product_id=(SELECT pk FROM _p) AND reason='Dropped on the floor'), 'C39 remarque : déclaration du manquant, retrait déjà appliqué');
SELECT ok((SELECT bool_and(source='staff') FROM stock_declarations WHERE product_id=(SELECT pk FROM _p)
   AND reason='Dropped on the floor'), 'C39b ADR-069 : la remarque du personnel reste source staff');
SELECT is(pg_temp.ds(pk), 5::numeric, 'C40 la remarque ne retire rien de la vitrine') FROM _p;
SELECT is(jsonb_array_length(get_display_day_closing_v3(current_date)->'remarks_due'), 1, 'C41 reste due : Delight seulement');

-- ── Correction par différence (propriétaire) ───────────────────────────────
CREATE FUNCTION pg_temp.fix(pk_q numeric, pd_q numeric, pf_q numeric, pr_q numeric, pq_q numeric DEFAULT 3) RETURNS jsonb
LANGUAGE sql AS $f$
  SELECT jsonb_build_array(jsonb_build_object('product_id',pk,'remaining_qty',pk_q), jsonb_build_object('product_id',pd,'remaining_qty',pd_q),
    jsonb_build_object('product_id',pf,'remaining_qty',pf_q), jsonb_build_object('product_id',pr,'remaining_qty',pr_q),
    jsonb_build_object('product_id',pq,'remaining_qty',pq_q), jsonb_build_object('product_id',pn,'remaining_qty',3)) FROM _p
$f$;
SELECT throws_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,gen_random_uuid())',
  pg_temp.rev(1),pg_temp.fix(6,4,5,7),'Recount'),'P0003','owner_required','C43 le caissier ne corrige pas');
SELECT throws_ok(format('SELECT correct_display_day_count_v2(%L,%L::jsonb,%L,gen_random_uuid())',
  pg_temp.rev(1),pg_temp.fix(6,4,5,7),'Recount'),'P0003','owner_required','C44 relais v2 : propriétaire seulement');
SELECT pg_temp.as_owner();
SELECT ok((SELECT jsonb_array_length(v->'items')=6 AND v ? 'history' FROM (SELECT get_display_day_closing_v3(current_date) v) x),
  'C45 propriétaire : comptage entier');
CREATE TEMP TABLE _decl AS SELECT count(*) n FROM stock_declarations WHERE product_id IN (SELECT unnest(ARRAY[pk,pd,pf,pr,pq,pn]) FROM _p);
-- Correction 1 : keep +1, discard -2, freeze +1, Delight +2 (l'écart Delight revient à 0).
INSERT INTO _r SELECT 'fix', correct_display_day_count_v4(pg_temp.rev(1), pg_temp.fix(6,4,5,7), 'Owner recount', k4) FROM _p;
SELECT is((SELECT (v->>'revision')::int FROM _r WHERE name='fix'), 2, 'C46 révision 2');
SELECT ok((correct_display_day_count_v3(pg_temp.rev(1), pg_temp.fix(6,4,5,7), 'Owner recount', k4)->>'idempotent_replay')::boolean,
  'C46b rejeu de la correction, par le relais v3') FROM _p;
SELECT throws_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,%L)',
  pg_temp.rev(1),pg_temp.fix(6,4,5,6),'Owner recount',(SELECT k4 FROM _p)),'22023','idempotency_conflict',
  'C46c même clé, autre correction : conflit');
SELECT is(pg_temp.ds(pk), 6::numeric, 'C47 keep +1 : vitrine +1') FROM _p;
SELECT ok(pg_temp.ds(pd)=4 AND pg_temp.mv(pd,2)='{"count_adjustment": -2}'::jsonb,
  'C48 discard compté en v4 : corrigé comme keep, vitrine -2') FROM _p;
SELECT ok(pg_temp.ds(pf)=0 AND pg_temp.ds(pr)=0, 'C49 freeze et Delight : vitrine inchangée') FROM _p;
SELECT is(pg_temp.mv(pf,2), '{"count_adjustment": 1, "freeze": -1}'::jsonb, 'C49b freeze +1 : remise +1 et sortie -1, somme nulle') FROM _p;
SELECT is(pg_temp.mv(pr,2), '{"count_adjustment": 2, "reserve_transfer": -2}'::jsonb,
  'C49c Delight +2 : remise +2 et transfert -2, somme nulle') FROM _p;
SELECT is((SELECT quantity_in FROM display_delight_reserve WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p)),
  7::numeric, 'C50 Delight +2 : la réserve du lendemain monte de 5 à 7');
SELECT ok((SELECT bool_and(CASE WHEN i.product_id=pf THEN i.transfer_qty=5 WHEN i.product_id=pr THEN i.transfer_qty=7 ELSE true END)
   FROM display_day_closing_items i, _p WHERE i.closing_id=pg_temp.rev(2)), 'C51 la révision garde la sortie corrigée');
SELECT is((SELECT count(*) FROM stock_declarations WHERE product_id IN (SELECT unnest(ARRAY[pk,pd,pf,pr,pq,pn]) FROM _p)),
  (SELECT n FROM _decl), 'C52 la correction ne crée ni ne touche aucune déclaration');
SELECT ok(stock_private.display_day_count_complete_v1(current_date),
  'C53 l''écart Delight revenu à 0 : complet sans remarque Delight');
SELECT is(jsonb_array_length(get_display_day_closing_v3(current_date)->'remarks_due'), 0, 'C42 plus aucune remarque due');
SELECT pg_temp.as_cashier();
SELECT throws_ok(format('SELECT submit_display_count_remarks_v1(current_date,%L::jsonb,%L::uuid)',
  jsonb_build_array(jsonb_build_object('product_id',(SELECT pr FROM _p),'waste_reason','other','note','Not found')),(SELECT k3 FROM _p)),
  '22023','remark_not_due','C53b remarque Delight après correction : plus due');
SELECT pg_temp.as_owner();
-- Correction 2 : keep -1, freeze -1 (retour à 4, écart 0), Delight -3, optional +1 (corrigé comme keep).
SELECT lives_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,gen_random_uuid())',
  pg_temp.rev(2),pg_temp.fix(5,4,4,4,4),'Second recount'),'C53c correction à la baisse acceptée');
SELECT is(pg_temp.ds(pk), 5::numeric, 'C53d keep -1 : vitrine -1') FROM _p;
SELECT is(pg_temp.mv(pk,3), '{"count_adjustment": -1}'::jsonb, 'C53e keep -1 : remise -1') FROM _p;
SELECT ok(pg_temp.ds(pf)=0 AND pg_temp.mv(pf,3)='{"count_adjustment": -1, "freeze": 1}'::jsonb,
  'C53f freeze -1 : remise -1 et retour +1, vitrine inchangée') FROM _p;
SELECT ok(pg_temp.ds(pr)=0 AND pg_temp.mv(pr,3)='{"count_adjustment": -3, "reserve_transfer": 3}'::jsonb,
  'C53g Delight -3 : remise -3 et retour +3, vitrine inchangée') FROM _p;
SELECT is((SELECT quantity_in FROM display_delight_reserve WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p)),
  4::numeric, 'C53h Delight -3 : la réserve du lendemain baisse de 7 à 4');
SELECT ok(pg_temp.ds(pq)=4 AND pg_temp.mv(pq,3)='{"count_adjustment": 1}'::jsonb,
  'C53i optional (règle discard) corrigé comme keep : vitrine +1') FROM _p;
SELECT ok(NOT stock_private.display_day_count_complete_v1(current_date)
  AND (SELECT (e->>'missing_qty')::numeric=3 FROM jsonb_array_elements(get_display_day_closing_v3(current_date)->'remarks_due') e
        WHERE (e->>'product_id')::uuid=(SELECT pr FROM _p)),
  'C53j l''écart Delight revient (3) : remarque due, comptage incomplet');
SELECT pg_temp.as_cashier();
INSERT INTO _r SELECT 'rem_pr', submit_display_count_remarks_v1(current_date,
  jsonb_build_array(jsonb_build_object('product_id',pr,'waste_reason','other','note','Not found at count')), k5) FROM _p;
SELECT ok((SELECT (v->>'complete')::boolean FROM _r WHERE name='rem_pr')
  AND (SELECT missing_qty=3 AND closing_id=pg_temp.rev(1) FROM display_day_count_remarks WHERE product_id=(SELECT pr FROM _p)),
  'C53k remarque Delight sur la dernière révision (3), rattachée à la révision 1 : complet');
SELECT pg_temp.as_owner();
UPDATE display_delight_reserve SET quantity_sold=4 WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p);
SELECT throws_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,gen_random_uuid())',
  pg_temp.rev(3),pg_temp.fix(5,4,4,3,4),'Recount'),'P0001','reserve_already_used',
  'C54 baisse sur une réserve déjà vendue : refus');
UPDATE display_delight_reserve SET quantity_sold=0, quantity_expired=1 WHERE business_day=current_date+1 AND product_id=(SELECT pr FROM _p);
SELECT throws_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,gen_random_uuid())',
  pg_temp.rev(3),pg_temp.fix(5,4,4,5,4),'Recount'),'P0001','reserve_already_expired',
  'C54b hausse sur une réserve déjà expirée : refus');

-- ── ADR-068 : un jour compté avant la v4 garde la correction v3 ────────────
-- Comptage de la veille enregistré en version 3 : une correction du reste
-- `discard` ne touche pas la vitrine. La ligne ne porte pas de perte (la
-- contrainte de la table exigerait une déclaration) : seul compte la version.
INSERT INTO display_day_closings(id,business_day,revision,recorded_by,idempotency_key,request)
SELECT k5, current_date-1, 1, (SELECT op FROM _a), gen_random_uuid(),
  jsonb_build_object('business_day',current_date-1,'items','[]'::jsonb,'version',3) FROM _p;
INSERT INTO display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,waste_reason,waste_reason_code,
  reference_basis,expected_qty,day_end_rule,count_mode,transfer_qty)
SELECT k5, pd, 2, 0, NULL, NULL, 'display', 2, 'discard', 'required', 0 FROM _p;
SELECT lives_ok(format('SELECT correct_display_day_count_v4(%L,%L::jsonb,%L,gen_random_uuid())',
  (SELECT k5 FROM _p), jsonb_build_array(jsonb_build_object('product_id',(SELECT pd FROM _p),'remaining_qty',1)), 'Old recount'),
  'C54c correction d''un jour compté en v3 acceptée');
SELECT ok(pg_temp.ds(pd)=4 AND NOT EXISTS(SELECT 1 FROM display_movements m JOIN display_day_closings c ON c.id=m.reference_id
   WHERE m.product_id=pd AND c.business_day=current_date-1 AND c.revision=2),
  'C54d discard d''un jour v3 : aucun mouvement, vitrine inchangée') FROM _p;

-- ── Droits ─────────────────────────────────────────────────────────────────
SELECT ok(NOT has_function_privilege('anon','public.submit_display_day_closing_v4(date,jsonb,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.submit_display_day_closing_v5(date,jsonb,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.correct_display_day_count_v4(uuid,jsonb,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.submit_display_day_closing_v3(date,jsonb,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.submit_display_count_remarks_v1(date,jsonb,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.get_display_day_closing_v3(date)','EXECUTE')
  AND NOT has_function_privilege('anon','public.correct_display_day_count_v3(uuid,jsonb,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.get_operational_products_v4()','EXECUTE'), 'C55 anon n''exécute aucune RPC neuve');
SELECT ok(has_function_privilege('authenticated','public.submit_display_day_closing_v4(date,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.submit_display_day_closing_v5(date,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.correct_display_day_count_v4(uuid,jsonb,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.submit_display_day_closing_v3(date,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.submit_display_count_remarks_v1(date,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.get_display_day_closing_v3(date)','EXECUTE')
  AND has_function_privilege('authenticated','public.correct_display_day_count_v3(uuid,jsonb,text,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.get_operational_products_v4()','EXECUTE'), 'C56 authenticated les exécute');
SELECT ok(NOT has_function_privilege('authenticated','stock_private.submit_display_day_closing_legacy_v1(date,jsonb,uuid)','EXECUTE')
  AND NOT has_function_privilege('authenticated','stock_private.display_day_count_complete_v1(date)','EXECUTE')
  AND NOT has_table_privilege('authenticated','public.display_day_count_remarks','SELECT'), 'C57 helpers et table de remarques fermés au client');
SELECT ok(NOT has_function_privilege('authenticated','stock_private.submit_day_waste_v2(uuid,numeric,text,uuid,waste_reason)','EXECUTE')
  AND NOT has_function_privilege('anon','stock_private.submit_day_waste_v2(uuid,numeric,text,uuid,waste_reason)','EXECUTE'),
  'C58 le helper de perte du comptage est fermé au client');

SELECT * FROM finish();
ROLLBACK;
