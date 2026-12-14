-- ADR-073 (remplace ADR-038 déc. 1) — la finalisation d'inventaire corrige le
-- stock tel qu'il était à la CRÉATION de l'inventaire ; les mouvements
-- enregistrés depuis restent appliqués. ADR-038 déc. 3 : le propriétaire
-- finalise ce qu'il a compté lui-même. DEV sous ROLLBACK.
--
-- Le ledger horodate à now() (constant dans la transaction) : l'inventaire est
-- donc daté une heure plus tôt, et le stock de départ est posé sur la fiche
-- produit, sans mouvement, pour être antérieur à la création.
--   A : stock 4 à la création, compté 10, puis +3 reçu  -> mouvement +6, final 13
--   B : stock 5 à la création, compté 3,  puis -2 sorti -> mouvement -2, final 1
--   C : stock 8 à la création, compté 8,  puis -1 sorti -> aucun mouvement, final 7
--   D : stock 1 à la création, compté 0,  puis -2 sorti -> mouvement -1, final -2 (non refusé)
BEGIN;
SET LOCAL statement_timeout='60s';
\ir helpers/pin_session.sql
CREATE TEMP TABLE opname_absolute_results(n serial,tap text) ON COMMIT DROP;
INSERT INTO opname_absolute_results(tap) SELECT plan(19);
DO $test$
DECLARE
  owner_auth uuid:=gen_random_uuid(); owner_profile uuid:=gen_random_uuid();
  counter_auth uuid:=gen_random_uuid(); counter_profile uuid:=gen_random_uuid();
  role_name text:='OPNABS-'||left(gen_random_uuid()::text,8);
  category uuid:=gen_random_uuid();
  prod_a uuid:=gen_random_uuid(); prod_b uuid:=gen_random_uuid(); prod_c uuid:=gen_random_uuid(); prod_d uuid:=gen_random_uuid();
  v_count uuid:=gen_random_uuid(); item_a uuid; item_b uuid; item_c uuid; item_d uuid;
  result jsonb; replay jsonb;
BEGIN
  INSERT INTO auth.users(id) VALUES(owner_auth),(counter_auth);
  INSERT INTO roles(code,name) VALUES(role_name,'Opname absolute counter');
  INSERT INTO user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active) VALUES
    (owner_profile,owner_auth,'OPNABS-'||left(owner_profile::text,8),'Opname absolute owner','SUPER_ADMIN',hash_pin('358247'),true),
    (counter_profile,counter_auth,'OPNABS-'||left(counter_profile::text,8),'Opname absolute counter',role_name,hash_pin('358247'),true);
  INSERT INTO user_permission_overrides(user_profile_id,permission_code,is_granted,reason)
    VALUES (counter_profile,'inventory.opname.create',true,'Opname absolute fixture');
  PERFORM pg_temp.authenticate_pin(owner_auth);
  INSERT INTO categories(id,name,slug,category_type) VALUES(category,'Opname absolute','opn-abs-'||category,'raw_material');
  INSERT INTO products(id,sku,name,category_id,retail_price,current_stock,cost_price,unit,product_type,is_active,track_inventory,deduct_stock) VALUES
    (prod_a,'OPNABS-A-'||left(prod_a::text,8),'Opname absolute A',category,0,4,1000,'pcs','finished',true,true,true),
    (prod_b,'OPNABS-B-'||left(prod_b::text,8),'Opname absolute B',category,0,5,1000,'pcs','finished',true,true,true),
    (prod_c,'OPNABS-C-'||left(prod_c::text,8),'Opname absolute C',category,0,8,1000,'pcs','finished',true,true,true),
    (prod_d,'OPNABS-D-'||left(prod_d::text,8),'Opname absolute D',category,0,1,1000,'pcs','finished',true,true,true);

  -- Le propriétaire compte lui-même ; l'inventaire est créé une heure plus tôt.
  INSERT INTO inventory_counts(id,count_number,created_by,created_at)
    VALUES(v_count,'OPNABS-'||v_count,owner_profile,now() - interval '1 hour');
  item_a:=(add_opname_item_v4(v_count,prod_a)->>'item_id')::uuid;
  item_b:=(add_opname_item_v4(v_count,prod_b)->>'item_id')::uuid;
  item_c:=(add_opname_item_v4(v_count,prod_c)->>'item_id')::uuid;
  item_d:=(add_opname_item_v4(v_count,prod_d)->>'item_id')::uuid;
  PERFORM set_opname_count_v3(item_a,10);
  PERFORM set_opname_count_v3(item_b,3);
  PERFORM set_opname_count_v3(item_c,8);
  PERFORM set_opname_count_v3(item_d,0);
  PERFORM validate_opname_v2(v_count);

  -- Le stock bouge après la création de l'inventaire (ventes, production du matin).
  PERFORM record_stock_movement_v2(p_product_id:=prod_a,p_movement_type:='incoming',p_quantity:=3,p_reason:='Opname absolute after creation');
  PERFORM record_stock_movement_v2(p_product_id:=prod_b,p_movement_type:='adjustment_out',p_quantity:=-2,p_reason:='Opname absolute after creation');
  PERFORM record_stock_movement_v2(p_product_id:=prod_c,p_movement_type:='adjustment_out',p_quantity:=-1,p_reason:='Opname absolute after creation');
  PERFORM record_stock_movement_v2(p_product_id:=prod_d,p_movement_type:='adjustment_out',p_quantity:=-2,p_reason:='Opname absolute after creation',p_allow_negative:=true);

  -- Un compte sans la qualité de propriétaire ne finalise pas.
  PERFORM pg_temp.authenticate_pin(counter_auth);
  INSERT INTO opname_absolute_results(tap)
    SELECT throws_ok(format('SELECT finalize_opname_v8(%L)',v_count),'P0003','forbidden','non-owner cannot finalize');

  PERFORM pg_temp.authenticate_pin(owner_auth);
  INSERT INTO opname_absolute_results(tap)
    SELECT is((SELECT count(*) FROM inventory_count_items WHERE count_id=v_count AND counted_by=owner_profile),
              (SELECT count(*) FROM inventory_count_items WHERE count_id=v_count),'fixture: every line was counted by the owner');
  result:=finalize_opname_v8(v_count);
  replay:=finalize_opname_v8(v_count);

  INSERT INTO opname_absolute_results(tap)
    SELECT is(result->>'status','finalized','owner finalizes a count they counted themselves')
    UNION ALL SELECT is((SELECT current_stock FROM products WHERE id=prod_a),13::numeric,'A: counted 10 plus the 3 received after creation')
    UNION ALL SELECT is((SELECT current_stock FROM products WHERE id=prod_b),1::numeric,'B: counted 3 minus the 2 taken out after creation')
    UNION ALL SELECT is((SELECT current_stock FROM products WHERE id=prod_c),7::numeric,'C: counted 8 minus the 1 taken out after creation')
    UNION ALL SELECT is((SELECT current_stock FROM products WHERE id=prod_d),-2::numeric,'D: a negative result is not refused')
    UNION ALL SELECT is((SELECT quantity FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_a),6::numeric,'A: the movement applies +6 against the stock at creation')
    UNION ALL SELECT is((SELECT metadata->>'stock_at_snapshot' FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_a)::numeric,4::numeric,'A: the movement records the stock rebuilt at creation')
    UNION ALL SELECT is((SELECT metadata->>'stock_before' FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_a)::numeric,7::numeric,'A: the movement records the stock read at finalization')
    UNION ALL SELECT is((SELECT metadata->>'count_variance' FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_a)::numeric,6::numeric,'A: the movement keeps the count-time variance')
    UNION ALL SELECT is((SELECT movement_type::text||':'||(quantity=-2) FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_b),'opname_out:true','B: the movement applies -2')
    UNION ALL SELECT is((SELECT count(*) FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count AND product_id=prod_c),0::bigint,'C: no movement when the stock at creation equals the count')
    UNION ALL SELECT is((result->>'movements_emitted')::int,3,'three movements emitted')
    UNION ALL SELECT is(replay->>'idempotent_replay','true','replay returns the existing result')
    UNION ALL SELECT is((SELECT count(*) FROM stock_movements WHERE reference_type='opname' AND reference_id=v_count),3::bigint,'replay emits no extra movement')
    UNION ALL SELECT is((SELECT actor_id::text||':'||(metadata->>'applied_mode') FROM audit_logs WHERE entity_id=v_count AND action='opname.finalize'),owner_profile::text||':snapshot_at_creation','audit records the owner profile and the snapshot mode')
    UNION ALL SELECT ok(NOT has_function_privilege('anon','public.finalize_opname_v8(uuid,uuid)','EXECUTE'),'anon cannot execute finalize_opname_v8')
    UNION ALL SELECT ok(to_regprocedure('public.finalize_opname_v7(uuid,uuid)') IS NULL,'finalize_opname_v7 is dropped');
END $test$;
INSERT INTO opname_absolute_results(tap) SELECT * FROM finish();
SELECT jsonb_build_object('target','ikcyvlovptebroadgtvd','observed_at',clock_timestamp(),'tap',(SELECT jsonb_agg(tap ORDER BY n) FROM opname_absolute_results));
ROLLBACK;
