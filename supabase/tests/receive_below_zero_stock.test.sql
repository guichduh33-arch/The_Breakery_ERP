-- Une réception passe même quand le stock reste sous zéro après l'entrée.
-- Les sorties gardent leur contrôle de stock.
BEGIN;
\ir helpers/pin_session.sql
\ir helpers/po_invoice_verified.sql
SELECT plan(10);
CREATE TEMP TABLE fx(product uuid, po uuid, line uuid, k uuid, result jsonb, err text);
DO $$
DECLARE
  a uuid := gen_random_uuid(); p uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  s uuid := gen_random_uuid(); product uuid := gen_random_uuid(); po uuid; line uuid;
BEGIN
  INSERT INTO auth.users(id) VALUES(a);
  INSERT INTO public.user_profiles(id,auth_user_id,employee_code,full_name,role_code,pin_hash,is_active)
  VALUES(p,a,'RBZ-'||left(p::text,8),'Below zero fixture','SUPER_ADMIN',public.hash_pin('285741'),true);
  PERFORM pg_temp.authenticate_pin(a);
  INSERT INTO public.categories(id,name,slug,category_type)
  VALUES(c,'Below zero fixture','rbz-'||c,'raw_material');
  INSERT INTO public.suppliers(id,code,name,payment_terms_days,is_active)
  VALUES(s,'RBZ-'||left(s::text,8),'Below zero fixture',30,true);
  INSERT INTO public.products(id,sku,name,category_id,retail_price,current_stock,cost_price,
    unit,product_type,is_active,track_inventory,deduct_stock)
  VALUES(product,'RBZ-'||left(product::text,8),'Below zero fixture',c,200,-1.064,25000,
    'kg','finished',true,true,true);
  po := (public.create_purchase_order_v4(p_supplier_id:=s,
    p_items:=jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2.533,
      'unit','kg','unit_cost',30000)),
    p_payment_terms:='credit',p_vat_rate:=0)->>'po_id')::uuid;
  SELECT id INTO STRICT line FROM public.purchase_order_items WHERE po_id=po;
  INSERT INTO fx VALUES(product,po,line,gen_random_uuid(),NULL,NULL);
END $$;

-- Réception partielle trop petite pour ramener le stock à zéro.
DO $$
DECLARE r jsonb;
BEGIN
  SELECT public.receive_purchase_order_v10(f.po,
    jsonb_build_array(jsonb_build_object('po_item_id',f.line,'received_quantity',0.533)),f.k)
    INTO r FROM fx f;
  UPDATE fx SET result=r;
EXCEPTION WHEN OTHERS THEN
  UPDATE fx SET err=SQLERRM;
END $$;

SELECT is((SELECT err FROM fx),NULL,'a receipt smaller than the deficit is accepted');
SELECT is((SELECT p.current_stock FROM public.products p,fx WHERE p.id=fx.product),-0.531::numeric,
  'the receipt reduces the deficit and stock stays below zero');
SELECT is((SELECT m.quantity FROM public.stock_movements m,fx
  WHERE m.metadata->>'grn_id'=fx.result->>'grn_id'),0.533::numeric,
  'the ledger holds the received quantity');
SELECT is((SELECT p.cost_price FROM public.products p,fx WHERE p.id=fx.product),30000::numeric,
  'cost restarts from the receipt when stock was below zero (ADR-042)');
SELECT ok((SELECT j.total_debit=15990 AND j.total_credit=15990 FROM public.journal_entries j,fx
  WHERE j.reference_type='purchase' AND j.reference_id=(fx.result->>'grn_id')::uuid),
  'the purchase entry is balanced on the received value');

-- Rejeu : même réception, aucun second mouvement.
SELECT ok((SELECT (public.receive_purchase_order_v10(fx.po,
    jsonb_build_array(jsonb_build_object('po_item_id',fx.line,'received_quantity',0.533)),fx.k)
    ->>'idempotent_replay')::boolean FROM fx),'replay returns the first receipt');
SELECT is((SELECT p.current_stock FROM public.products p,fx WHERE p.id=fx.product),-0.531::numeric,
  'replay does not change stock');

-- Les sorties restent contrôlées par la primitive.
SELECT throws_ok($q$ SELECT public.record_stock_movement_v2(p_product_id:=fx.product,
  p_movement_type:='waste',p_quantity:=-0.1,p_reason:='Below zero fixture') FROM fx $q$,
  'P0002','insufficient_stock','a stock exit below zero is still refused');

SELECT ok(to_regprocedure('public.receive_purchase_order_v9(uuid,jsonb,uuid)') IS NULL,
  'the previous version is dropped');
SELECT ok(NOT has_function_privilege('anon','public.receive_purchase_order_v10(uuid,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('authenticated','public.receive_purchase_order_v10(uuid,jsonb,uuid)','EXECUTE')
  AND has_function_privilege('service_role','public.receive_purchase_order_v10(uuid,jsonb,uuid)','EXECUTE'),
  'authenticated and service_role execute the new version, anon does not');
SELECT * FROM finish();
ROLLBACK;
