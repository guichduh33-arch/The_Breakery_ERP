-- ADR-036 et ADR-065 : parcours publics création / édition / retrait / annulation.
-- Création et édition laissent la vitrine ; le retrait la déduit sans jamais
-- bloquer (vitrine vide ou absente) ; l'annulation rend ce que le retrait a pris.
-- Toutes les fixtures et mutations sont annulées ; aucune donnée métier conservée.
BEGIN;
\ir helpers/b2b_edit.sql
CREATE TEMP TABLE channel_stock_checks(name text, passed boolean);
DO $test$
DECLARE
 v_uid uuid; v_customer uuid; v_product uuid; v_recipe uuid;
 v_order uuid; v_line uuid; v_revision timestamptz; v_result jsonb;
 v_key uuid; v_items jsonb; v_display numeric; v_initial numeric;
 v_count bigint; v_before numeric; v_case integer;
BEGIN
 SELECT auth_user_id INTO STRICT v_uid FROM public.user_profiles
 WHERE deleted_at IS NULL AND is_active
   -- ADR-055 règle 7 (2026-12-05) : annuler une commande retirée = SUPER_ADMIN.
   AND role_code = 'SUPER_ADMIN'
   AND public.has_permission(auth_user_id,'b2b.read')
   AND public.has_permission(auth_user_id,'pos.sale.create')
   AND public.has_permission(auth_user_id,'b2b.order.cancel') LIMIT 1;
 PERFORM set_config('request.jwt.claim.sub',v_uid::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',v_uid)::text,true);
 INSERT INTO public.customers(name,customer_type,b2b_credit_limit,b2b_current_balance)
 VALUES('Independent display fixture','b2b',NULL,0) RETURNING id INTO v_customer;
 UPDATE public.business_config SET allow_negative_stock=true;

 -- Même contrat avec vitrine vide, absente ou positive, et un produit différent par cas.
 FOR v_case IN 0..2 LOOP
  INSERT INTO public.products(sku,name,category_id,retail_price,current_stock,
    track_inventory,deduct_stock,is_display_item,unit)
  VALUES('CHANNEL-'||gen_random_uuid(),'Independent display fixture',
    (SELECT id FROM public.categories LIMIT 1),10000,10,true,false,true,'pcs')
  RETURNING id INTO v_product;
  v_initial := CASE WHEN v_case=2 THEN 7 ELSE 0 END;
  IF v_case=1 THEN
   DELETE FROM public.display_stock WHERE product_id=v_product;
  ELSE
   UPDATE public.display_stock SET quantity=v_initial WHERE product_id=v_product;
  END IF;
  v_items := jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',2));
  v_key := gen_random_uuid();
  v_result := pg_temp.create_b2b_edit_fixture(v_customer,v_items,NULL,NULL,v_key);
  v_order := (v_result->>'order_id')::uuid;
  INSERT INTO channel_stock_checks SELECT 'create keeps general stock, display case '||v_case,
   current_stock=10 FROM public.products WHERE id=v_product;
  SELECT count(*) INTO v_count FROM public.stock_movements WHERE reference_id=v_order;
  v_result := pg_temp.create_b2b_edit_fixture(v_customer,v_items,NULL,NULL,v_key);
  INSERT INTO channel_stock_checks SELECT 'create replay is stock-neutral, display case '||v_case,
   (v_result->>'idempotent_replay')::boolean AND count(*)=v_count
   FROM public.stock_movements WHERE reference_id=v_order;
  SELECT id INTO v_line FROM public.order_items WHERE order_id=v_order;
  SELECT updated_at INTO v_revision FROM public.orders WHERE id=v_order;
  v_items := jsonb_build_array(jsonb_build_object('id',v_line,'product_id',v_product,'quantity',4));
  v_result := public.edit_b2b_order_v5(v_order,v_items,NULL,v_revision,gen_random_uuid());
  INSERT INTO channel_stock_checks SELECT 'edit increase keeps general stock, case '||v_case,
   current_stock=10 FROM public.products WHERE id=v_product;
  SELECT updated_at INTO v_revision FROM public.orders WHERE id=v_order;
  -- La disponibilité est un avertissement de création/édition ; le retrait est le gate.
  INSERT INTO channel_stock_checks VALUES('edit oversell warned, case '||v_case,
   public.check_b2b_stock_availability_v1(jsonb_build_array(jsonb_build_object('product_id',v_product,'quantity',11)))='{"available":false}'::jsonb);
  INSERT INTO channel_stock_checks SELECT 'availability check leaves general unchanged, case '||v_case,
   current_stock=10 FROM public.products WHERE id=v_product;
  v_items := jsonb_build_array(jsonb_build_object('id',v_line,'product_id',v_product,'quantity',1));
  v_result := public.edit_b2b_order_v5(v_order,v_items,NULL,v_revision,gen_random_uuid());
  INSERT INTO channel_stock_checks SELECT 'edit decrease keeps general stock, case '||v_case,
   current_stock=10 FROM public.products WHERE id=v_product;
  INSERT INTO channel_stock_checks SELECT 'create and edit leave display untouched, case '||v_case,
   CASE WHEN v_case=1 THEN NOT EXISTS(SELECT 1 FROM public.display_stock WHERE product_id=v_product)
    ELSE (SELECT quantity=v_initial FROM public.display_stock WHERE product_id=v_product) END
   AND NOT EXISTS(SELECT 1 FROM public.display_movements WHERE product_id=v_product);
  PERFORM public.update_b2b_pickup_v4(v_order,NULL,true);
  INSERT INTO channel_stock_checks SELECT 'pickup deducts general stock, case '||v_case,
   current_stock=9 FROM public.products WHERE id=v_product;
  -- ADR-065 : jamais bloquant ; une vitrine absente se crée, et passe sous zéro.
  INSERT INTO channel_stock_checks SELECT 'pickup deducts display without blocking, case '||v_case,
   quantity=v_initial-1 FROM public.display_stock WHERE product_id=v_product;
  UPDATE public.user_profiles SET pin_hash=hash_pin('112233'),failed_login_attempts=0,locked_until=NULL WHERE auth_user_id=auth.uid(); PERFORM public.cancel_b2b_order_v7(v_order,'Independent display test','112233',gen_random_uuid());
  INSERT INTO channel_stock_checks SELECT 'cancel restores general stock, case '||v_case,
   current_stock=10 FROM public.products WHERE id=v_product;
  INSERT INTO channel_stock_checks SELECT 'cancel restores display, case '||v_case,
   quantity=v_initial FROM public.display_stock WHERE product_id=v_product;
  INSERT INTO channel_stock_checks SELECT 'pickup and cancel write one display movement each, case '||v_case,
   count(*)=2 AND sum(quantity)=0 FROM public.display_movements WHERE product_id=v_product;
 END LOOP;

 -- Un ingrédient suivi en stock peut aussi être un article vitrine ; la recette B2B
 -- consomme son général et, au retrait, sa vitrine (ADR-065), sans exiger de
 -- stock propre au produit vendu.
 UPDATE public.display_stock SET quantity=0 WHERE product_id=v_product;
 SELECT count(*) INTO v_count FROM public.display_movements WHERE product_id=v_product;
 INSERT INTO public.products(sku,name,category_id,retail_price,current_stock,
    track_inventory,deduct_stock,is_display_item,unit)
 VALUES('CHANNEL-'||gen_random_uuid(),'B2B recipe fixture',
   (SELECT id FROM public.categories LIMIT 1),10000,0,false,true,false,'pcs')
 RETURNING id INTO v_recipe;
 INSERT INTO public.recipes(product_id,material_id,quantity,unit) VALUES(v_recipe,v_product,2,'pcs');
 v_result := pg_temp.create_b2b_edit_fixture(v_customer,
   jsonb_build_array(jsonb_build_object('product_id',v_recipe,'quantity',2)),NULL,NULL,gen_random_uuid());
 v_order := (v_result->>'order_id')::uuid;
 PERFORM public.update_b2b_pickup_v4(v_order,NULL,true);
 INSERT INTO channel_stock_checks SELECT 'recipe consumes displayed ingredient general stock',
   current_stock=6 FROM public.products WHERE id=v_product;
 INSERT INTO channel_stock_checks SELECT 'recipe pickup deducts displayed ingredient display',
   quantity=-4 FROM public.display_stock WHERE product_id=v_product;
 UPDATE public.user_profiles SET pin_hash=hash_pin('112233'),failed_login_attempts=0,locked_until=NULL WHERE auth_user_id=auth.uid(); PERFORM public.cancel_b2b_order_v7(v_order,'Independent recipe display test','112233',gen_random_uuid());
 INSERT INTO channel_stock_checks SELECT 'recipe cancellation restores general stock',
   current_stock=10 FROM public.products WHERE id=v_product;
 INSERT INTO channel_stock_checks SELECT 'recipe cancellation restores display exactly',
   quantity=0 AND (SELECT count(*) FROM public.display_movements WHERE product_id=v_product)=v_count+2
   FROM public.display_stock WHERE product_id=v_product;
 UPDATE public.products SET current_stock=0 WHERE id=v_product;
 BEGIN
  v_result := pg_temp.create_b2b_edit_fixture(v_customer,
   jsonb_build_array(jsonb_build_object('product_id',v_recipe,'quantity',1)),NULL,NULL,gen_random_uuid());
  PERFORM public.update_b2b_pickup_v4((v_result->>'order_id')::uuid,NULL,true);
  INSERT INTO channel_stock_checks VALUES('recipe rejects missing general stock despite negative flag',false);
 EXCEPTION WHEN SQLSTATE 'P0002' THEN
  INSERT INTO channel_stock_checks VALUES('recipe rejects missing general stock despite negative flag',true);
 END;
END $test$;
SELECT plan((SELECT count(*)::integer FROM channel_stock_checks));
SELECT ok(passed,name) FROM channel_stock_checks;
SELECT * FROM finish();
ROLLBACK;
