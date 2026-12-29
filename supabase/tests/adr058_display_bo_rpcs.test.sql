-- ADR-058, lot L3 (back-office) — réglages de vitrine, drapeau du combo
-- Delight et revue du comptage (20261207000021 et 20261207000022,
-- spécification 058x sections 2, 6.4 à 6.8, 7 et 11).
--
-- Fixture propre à la transaction : un propriétaire dont le profil diffère de
-- l'identité d'authentification (pour prouver `actor_id` = profil), un
-- caissier sans droit de stock, un lecteur du stock, quatre produits, un
-- comptage d'un jour métier ancien (2001-03-10) avec une correction, une
-- remarque, une perte de règle, deux réserves Delight et un manque de rejeu.
-- Aucune ligne existante n'est modifiée ; tout disparaît avec le ROLLBACK.
BEGIN;
\ir helpers/cancel_contract.sql
SELECT plan(35);

CREATE TEMP TABLE _r AS SELECT gen_random_uuid() oa, gen_random_uuid() op, gen_random_uuid() ca, gen_random_uuid() cp,
  gen_random_uuid() va, gen_random_uuid() vp,
  gen_random_uuid() pk, gen_random_uuid() pz, gen_random_uuid() pr, gen_random_uuid() pn, gen_random_uuid() pc,
  gen_random_uuid() pdel, gen_random_uuid() c1, gen_random_uuid() c2, gen_random_uuid() dr, gen_random_uuid() dz,
  gen_random_uuid() ord, '2001-03-10'::date d,
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1) cat;
INSERT INTO auth.users(id,email)
SELECT oa, oa||'@adr058-bo.invalid' FROM _r UNION ALL
SELECT ca, ca||'@adr058-bo.invalid' FROM _r UNION ALL
SELECT va, va||'@adr058-bo.invalid' FROM _r;
INSERT INTO user_profiles(id,auth_user_id,employee_code,full_name,pin_hash,role_code,is_active)
SELECT op, oa, 'A58B-O-'||left(op::text,8), 'adr058 bo owner', 'invalid-test-hash', 'SUPER_ADMIN', true FROM _r UNION ALL
SELECT cp, ca, 'A58B-C-'||left(cp::text,8), 'adr058 bo cashier', 'invalid-test-hash', 'CASHIER', true FROM _r UNION ALL
SELECT vp, va, 'A58B-V-'||left(vp::text,8), 'adr058 bo viewer', 'invalid-test-hash', 'CASHIER', true FROM _r;
INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
SELECT cp, 'reports.inventory.read', false, 'adr058 bo fixture' FROM _r UNION ALL
SELECT vp, 'reports.inventory.read', true, 'adr058 bo fixture' FROM _r
ON CONFLICT(user_profile_id,permission_code) DO UPDATE SET is_granted=EXCLUDED.is_granted, expires_at=NULL;

INSERT INTO products(id,sku,name,category_id,retail_price,cost_price,current_stock,unit,track_inventory,is_active,
  is_display_item,display_day_end_rule,display_count_mode,display_max_age_hours,product_type,deleted_at)
SELECT pk,'A58B-K-'||left(pk::text,8),'adr058 bo keep',cat,10000,1000,0,'pcs',true,true,true,'keep'::display_day_end_rule,'required'::display_count_mode,NULL::int,'finished',NULL::timestamptz FROM _r UNION ALL
SELECT pz,'A58B-Z-'||left(pz::text,8),'adr058 bo discard',cat,10000,1000,0,'pcs',true,true,true,'discard','required',NULL,'finished',NULL FROM _r UNION ALL
SELECT pr,'A58B-R-'||left(pr::text,8),'adr058 bo reserve',cat,10000,1000,0,'pcs',true,true,true,'delight_reserve','required',NULL,'finished',NULL FROM _r UNION ALL
SELECT pn,'A58B-N-'||left(pn::text,8),'adr058 bo not display',cat,10000,1000,0,'pcs',true,true,false,'keep','required',NULL,'finished',NULL FROM _r UNION ALL
SELECT pc,'A58B-C-'||left(pc::text,8),'adr058 bo combo',cat,10000,1000,0,'pcs',false,true,false,'keep','required',NULL,'combo',NULL FROM _r UNION ALL
SELECT pdel,'A58B-X-'||left(pdel::text,8),'adr058 bo deleted',cat,10000,1000,0,'pcs',true,true,true,'keep','required',NULL,'finished',now() FROM _r;

-- Comptage du jour D par le caissier, puis correction par le propriétaire.
INSERT INTO stock_declarations(id,operation,product_id,quantity,baseline_quantity,reason,waste_reason,declared_by,idempotency_key,display_withdrawal_applied)
SELECT dz,'display_waste',pz,2,2,'leftover','leftover'::waste_reason,cp,gen_random_uuid(),false FROM _r UNION ALL
SELECT dr,'display_waste',pk,2,0,'dropped on floor','damaged'::waste_reason,cp,gen_random_uuid(),true FROM _r;
INSERT INTO display_day_closings(id,business_day,revision,supersedes_id,recorded_by,recorded_at,correction_reason,idempotency_key,request)
SELECT c1,d,1,NULL,cp,now()-interval '2 hours',NULL,gen_random_uuid(),'{}'::jsonb FROM _r;
INSERT INTO display_day_closings(id,business_day,revision,supersedes_id,recorded_by,recorded_at,correction_reason,idempotency_key,request)
SELECT c2,d,2,c1,op,now()-interval '1 hour','one croissant found',gen_random_uuid(),'{}'::jsonb FROM _r;
INSERT INTO display_day_closing_items(closing_id,product_id,remaining_qty,waste_qty,waste_reason,waste_reason_code,reference_basis,
  expected_qty,waste_declaration_id,day_end_rule,count_mode,transfer_qty)
SELECT c1,pk,3,0,NULL,NULL,'display',5,NULL,'keep'::display_day_end_rule,'required'::display_count_mode,0 FROM _r UNION ALL
SELECT c1,pz,2,2,'leftover','leftover'::waste_reason,'display',2,dz,'discard','required',0 FROM _r UNION ALL
SELECT c1,pr,4,0,NULL,NULL,'display',4,NULL,'delight_reserve','required',4 FROM _r UNION ALL
SELECT c2,pk,4,0,NULL,NULL,'display',5,NULL,'keep','required',0 FROM _r UNION ALL
SELECT c2,pz,2,2,'leftover','leftover','display',2,dz,'discard','required',0 FROM _r UNION ALL
SELECT c2,pr,4,0,NULL,NULL,'display',4,NULL,'delight_reserve','required',4 FROM _r;
INSERT INTO display_day_count_remarks(closing_id,product_id,missing_qty,waste_reason,note,declaration_id,recorded_by,idempotency_key,request)
SELECT c1,pk,2,'damaged','dropped on floor',dr,cp,gen_random_uuid(),'{}'::jsonb FROM _r;
INSERT INTO display_delight_reserve(business_day,product_id,quantity_in,quantity_sold,quantity_expired,source_closing_id)
SELECT d+1,pr,4,1,0,c1 FROM _r UNION ALL
SELECT d,pr,2,1,1,NULL FROM _r;
INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
SELECT cp,'delight_reserve.shortfall','order',ord,
  jsonb_build_object('business_day',d,'product_id',pr,'reserve_id',NULL,'offline_replay',true),
  jsonb_build_object('requested',2,'taken_from_reserve',1,'shortfall',1) FROM _r;

CREATE FUNCTION pg_temp.as_user(p_auth uuid) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM set_config('request.jwt.claim.sub',p_auth::text,true),
         set_config('request.jwt.claims',jsonb_build_object('sub',p_auth,'role','authenticated')::text,true);
END $f$;
CREATE FUNCTION pg_temp.probe(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'probe_rollback' USING ERRCODE='P0999';
  EXCEPTION WHEN OTHERS THEN
    r := CASE WHEN SQLSTATE='P0999' THEN 'ok' ELSE SQLSTATE||':'||SQLERRM END;
  END;
  RETURN r;
END $f$;

-- A. Droits sur les fonctions.
SELECT ok(NOT has_function_privilege('anon','public.set_product_display_settings_v1(uuid,display_day_end_rule,integer,display_feed,display_count_mode)','EXECUTE')
  AND NOT has_function_privilege('anon','public.set_delight_combo_v1(uuid,boolean)','EXECUTE')
  AND NOT has_function_privilege('anon','public.get_display_day_review_v1(date)','EXECUTE'), 'A1 anon n''exécute aucune des trois RPC');
SELECT ok(NOT EXISTS(SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a
   WHERE p.oid IN ('public.set_product_display_settings_v1(uuid,display_day_end_rule,integer,display_feed,display_count_mode)'::regprocedure,
                   'public.set_delight_combo_v1(uuid,boolean)'::regprocedure,'public.get_display_day_review_v1(date)'::regprocedure)
     AND a.grantee=0 AND a.privilege_type='EXECUTE')
  AND (SELECT bool_and(proacl IS NOT NULL) FROM pg_proc WHERE oid IN
   ('public.set_product_display_settings_v1(uuid,display_day_end_rule,integer,display_feed,display_count_mode)'::regprocedure,
    'public.set_delight_combo_v1(uuid,boolean)'::regprocedure,'public.get_display_day_review_v1(date)'::regprocedure)),
  'A2 PUBLIC n''a aucun EXECUTE (ACL explicites, non vides)');
SELECT ok(has_function_privilege('authenticated','public.set_product_display_settings_v1(uuid,display_day_end_rule,integer,display_feed,display_count_mode)','EXECUTE')
  AND has_function_privilege('authenticated','public.set_delight_combo_v1(uuid,boolean)','EXECUTE')
  AND (SELECT valid AND has_function_privilege('authenticated',
    CASE WHEN active THEN 'public.get_display_day_review_v2(date)' ELSE 'public.get_display_day_review_v1(date)' END,
    'EXECUTE') FROM pg_temp.cancel_contract), 'A3 authenticated exécute les RPC actives uniquement');
SELECT ok((SELECT bool_and(prosecdef) FROM pg_proc WHERE oid IN
   ('public.set_product_display_settings_v1(uuid,display_day_end_rule,integer,display_feed,display_count_mode)'::regprocedure,
    'public.set_delight_combo_v1(uuid,boolean)'::regprocedure,'public.get_display_day_review_v1(date)'::regprocedure)),
  'A4 les trois sont SECURITY DEFINER');

-- B. Réglages de vitrine.
SELECT pg_temp.as_user((SELECT ca FROM _r));
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''discard'',NULL,''manual'',''optional'')',(SELECT pk FROM _r))),
  'P0003:owner_required', 'B1 un caissier ne règle pas un produit');
SELECT is(pg_temp.probe(format('SELECT public.set_delight_combo_v1(%L,true)',(SELECT pc FROM _r))),
  'P0003:owner_required', 'B2 un caissier ne pose pas le drapeau Delight');
SELECT pg_temp.as_user((SELECT va FROM _r));
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''discard'',NULL,''manual'',''optional'')',(SELECT pk FROM _r))),
  'P0003:owner_required', 'B2b un lecteur du stock ne règle pas un produit');
SELECT is(pg_temp.probe(format('SELECT public.set_delight_combo_v1(%L,true)',(SELECT pc FROM _r))),
  'P0003:owner_required', 'B2c un lecteur du stock ne pose pas le drapeau Delight');
SELECT pg_temp.as_user(gen_random_uuid());
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''discard'',NULL,''manual'',''optional'')',(SELECT pk FROM _r)))
  ||' | '||pg_temp.probe(format('SELECT public.set_delight_combo_v1(%L,true)',(SELECT pc FROM _r)))
  ||' | '||pg_temp.probe(format('SELECT public.get_display_day_review_v1(%L)',(SELECT d FROM _r))),
  'P0003:owner_required | P0003:owner_required | P0003:permission_denied', 'B2d un appel sans profil est refusé partout');

SELECT pg_temp.as_user((SELECT oa FROM _r));
CREATE TEMP TABLE _set AS SELECT public.set_product_display_settings_v1((SELECT pk FROM _r),'discard',48,'manual','optional') j;
SELECT is((SELECT j->>'changed' FROM _set)||'/'||(SELECT j->>'display_day_end_rule' FROM _set)||'/'||(SELECT j->>'display_max_age_hours' FROM _set),
  'true/discard/48', 'B3 le propriétaire règle le produit, réponse au nouveau réglage');
SELECT is((SELECT display_day_end_rule::text||'/'||display_max_age_hours||'/'||display_feed::text||'/'||display_count_mode::text
   FROM products WHERE id=(SELECT pk FROM _r)), 'discard/48/manual/optional', 'B4 la ligne produit porte le réglage');
SELECT ok((SELECT count(*)=1 AND bool_and(a.actor_id=(SELECT op FROM _r) AND a.actor_id<>(SELECT oa FROM _r)
     AND a.entity_type='product' AND a.payload->'before'->>'display_day_end_rule'='keep'
     AND a.payload->'after'->>'display_day_end_rule'='discard' AND a.metadata->>'source'='backoffice')
   FROM audit_logs a WHERE a.action='product.display_settings_updated' AND a.entity_id=(SELECT pk FROM _r)),
  'B5 trace d''audit : actor_id = profil (pas auth.uid()), diff avant/après en payload');
SELECT is(public.set_product_display_settings_v1((SELECT pk FROM _r),'discard',48,'manual','optional')->>'changed', 'false',
  'B6 un réglage identique ne change rien');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action='product.display_settings_updated' AND entity_id=(SELECT pk FROM _r)), 1,
  'B7 aucun audit pour un appel sans changement');
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''keep'',NULL,''production'',''required'')',(SELECT pn FROM _r))),
  'P0001:not_display_item', 'B8 refus d''un produit hors vitrine');
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''keep'',0,''production'',''required'')',(SELECT pk FROM _r))),
  '22023:invalid_display_max_age', 'B9 refus d''une durée nulle');
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,''keep'',NULL,''production'',''required'')',(SELECT pdel FROM _r))),
  'P0002:product_not_found', 'B10 refus d''un produit supprimé');
SELECT is(pg_temp.probe(format('SELECT public.set_product_display_settings_v1(%L,NULL,NULL,''production'',''required'')',(SELECT pk FROM _r))),
  '22023:display_settings_required', 'B11 refus d''un réglage manquant');

-- C. Drapeau du combo Delight.
SELECT is(pg_temp.probe(format('SELECT public.set_delight_combo_v1(%L,true)',(SELECT pk FROM _r))),
  'P0001:not_combo', 'C1 refus d''un produit qui n''est pas un combo');
SELECT is(public.set_delight_combo_v1((SELECT pc FROM _r),true)->>'changed', 'true', 'C2 le propriétaire pose le drapeau');
SELECT ok((SELECT is_delight_combo FROM products WHERE id=(SELECT pc FROM _r))
  AND (SELECT count(*)=1 AND bool_and(actor_id=(SELECT op FROM _r) AND payload->'after'->>'is_delight_combo'='true')
       FROM audit_logs WHERE action='product.delight_combo_updated' AND entity_id=(SELECT pc FROM _r)),
  'C3 drapeau posé et tracé au profil');
SELECT is(public.set_delight_combo_v1((SELECT pc FROM _r),false)->>'changed', 'true', 'C4 le propriétaire retire le drapeau');
SELECT ok(NOT (SELECT is_delight_combo FROM products WHERE id=(SELECT pc FROM _r))
  AND (SELECT count(*)=1 AND bool_and(actor_id=(SELECT op FROM _r) AND payload->'before'->>'is_delight_combo'='true'
         AND payload->'after'->>'is_delight_combo'='false')
       FROM audit_logs WHERE action='product.delight_combo_updated' AND entity_id=(SELECT pc FROM _r)
         AND payload->'after'->>'is_delight_combo'='false'),
  'C5 retrait tracé, avant/après');
SELECT is(public.set_delight_combo_v1((SELECT pc FROM _r),false)->>'changed', 'false', 'C6 un appel identique ne change rien');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action='product.delight_combo_updated' AND entity_id=(SELECT pc FROM _r)), 2,
  'C7 aucun audit pour l''appel identique');
SELECT is(pg_temp.probe(format('SELECT public.set_delight_combo_v1(%L,NULL)',(SELECT pc FROM _r))),
  '22023:delight_flag_required', 'C8 refus d''un drapeau manquant');

-- D. Revue du comptage.
SELECT pg_temp.as_user((SELECT ca FROM _r));
SELECT is(pg_temp.probe(format('SELECT public.get_display_day_review_v1(%L)',(SELECT d FROM _r))),
  'P0003:permission_denied', 'D1 un caissier sans droit de stock ne lit pas la revue');
SELECT pg_temp.as_user((SELECT va FROM _r));
SELECT is(pg_temp.probe(format('SELECT public.get_display_day_review_v1(%L)',(SELECT d FROM _r))),
  'P0003:permission_denied', 'D2 un lecteur du stock (reports.inventory.read) ne lit pas la revue : propriétaire seul');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT is(pg_temp.probe('SELECT public.get_display_day_review_v1(NULL)'),
  '22023:business_day_required', 'D2b refus d''un jour métier manquant');
CREATE TEMP TABLE _rev AS SELECT public.get_display_day_review_v1((SELECT d FROM _r)) j;
SELECT ok((SELECT (j->'closing'->>'closing_id')::uuid=(SELECT c1 FROM _r) AND (j->'closing'->>'latest_closing_id')::uuid=(SELECT c2 FROM _r)
   AND (j->'closing'->>'revision')::int=2 AND (j->'closing'->>'recorded_by')::uuid=(SELECT cp FROM _r)
   AND j->'closing'->>'recorded_by_name'='adr058 bo cashier' AND (j->'closing'->>'complete')::boolean
   AND jsonb_array_length(j->'closing'->'history')=2 AND jsonb_typeof(j->'count_active')='boolean' FROM _rev),
  'D3 le propriétaire (seed) lit l''en-tête : révisions, auteur, complet, interrupteur');
SELECT ok((SELECT (x->>'expected_qty')::numeric=5 AND (x->>'counted_qty')::numeric=3 AND (x->>'corrected_qty')::numeric=4
   AND (x->>'missing_qty')::numeric=1 AND x->'remark'->>'note'='dropped on floor' AND x->'remark'->>'waste_reason'='damaged'
   AND (x->'remark'->>'recorded_by')::uuid=(SELECT cp FROM _r) AND x->'remark'->>'declaration_status'='pending'
   AND (x->'remark'->>'declaration_id')::uuid=(SELECT dr FROM _r) AND x->>'product_day_end_rule'='discard' AND x->>'day_end_rule'='keep'
   AND x->'rule_loss'='null'::jsonb
   FROM _rev, jsonb_array_elements(j->'items') x WHERE (x->>'product_id')::uuid=(SELECT pk FROM _r)),
  'D4 ligne keep : attendu, R, R'', manquant, remarque et sa déclaration, règle saisie et règle actuelle');
SELECT ok((SELECT (x->'rule_loss'->>'quantity')::numeric=2 AND x->'rule_loss'->>'reason_code'='leftover'
   AND (x->'rule_loss'->>'declaration_id')::uuid=(SELECT dz FROM _r) AND x->'rule_loss'->>'declaration_status'='pending'
   AND (x->>'missing_qty')::numeric=0 AND x->'remark'='null'::jsonb
   FROM _rev, jsonb_array_elements(j->'items') x WHERE (x->>'product_id')::uuid=(SELECT pz FROM _r)),
  'D5 ligne discard : perte de règle et sa déclaration');
SELECT ok((SELECT jsonb_array_length(j->'delight_reserve_created')=1 AND jsonb_array_length(j->'delight_reserve_of_day')=1
   AND (j->'delight_reserve_created'->0->>'quantity_in')::numeric=4 AND (j->'delight_reserve_created'->0->>'quantity_sold')::numeric=1
   AND (j->'delight_reserve_created'->0->>'quantity_left')::numeric=3
   AND (j->'delight_reserve_created'->0->>'business_day')::date=(SELECT d+1 FROM _r)
   AND (j->'delight_reserve_of_day'->0->>'quantity_expired')::numeric=1 FROM _rev),
  'D6 réserve créée (D+1) et réserve du jour D');
SELECT ok((SELECT jsonb_array_length(j->'replay_shortfalls')=1
   AND (j->'replay_shortfalls'->0->>'shortfall')::numeric=1 AND (j->'replay_shortfalls'->0->>'reference_id')::uuid=(SELECT ord FROM _r)
   AND (j->'replay_shortfalls'->0->>'product_id')::uuid=(SELECT pr FROM _r) FROM _rev),
  'D7 manque de rejeu hors ligne du jour');
SELECT ok((SELECT j->'closing'='null'::jsonb AND j->'items'='[]'::jsonb AND j->'replay_shortfalls'='[]'::jsonb
   FROM (SELECT public.get_display_day_review_v1('2001-01-02') j) s), 'D8 jour sans comptage : closing nul, listes vides');

SELECT * FROM finish();
ROLLBACK;
