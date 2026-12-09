-- ADR-064 : limites de la déduction vitrine au retrait B2B.
--  1. une vente B2B rejouée par l'import historique ne touche pas la vitrine ;
--  2. une commande B2B sans mouvement vitrine (retirée avant ADR-064) ne rend
--     rien à la vitrine à la restitution ;
--  3. une restitution par référence de commande (`p_display_reference_id`)
--     ne rend jamais plus que ce que le retrait de cette commande a déduit.
-- Les helpers internes sont appelés directement (rôle du runner pgTAP).
-- Toutes les fixtures sont annulées par le ROLLBACK.
BEGIN;
CREATE TEMP TABLE adr064_checks(name text, passed boolean);
DO $test$
DECLARE
 v_actor uuid; v_cust uuid; v_prod uuid; v_run uuid;
 v_hist uuid; v_old uuid; v_new uuid;
BEGIN
 SELECT id INTO STRICT v_actor FROM public.user_profiles
  WHERE deleted_at IS NULL AND is_active ORDER BY employee_code LIMIT 1;
 INSERT INTO public.customers(name,customer_type,b2b_credit_limit,b2b_current_balance)
  VALUES('ADR-064 limits fixture','b2b',NULL,0) RETURNING id INTO v_cust;
 INSERT INTO public.products(sku,name,category_id,retail_price,current_stock,
   track_inventory,deduct_stock,is_display_item,unit)
 VALUES('ADR064-'||gen_random_uuid(),'ADR-064 limits fixture',
   (SELECT id FROM public.categories LIMIT 1),10000,100,true,false,true,'pcs')
 RETURNING id INTO v_prod;
 INSERT INTO public.display_stock(product_id,quantity) VALUES(v_prod,10)
  ON CONFLICT(product_id) DO UPDATE SET quantity=10;

 -- 1. Commande B2B adossée à un document d'import historique.
 INSERT INTO public.orders(order_number,order_type,status,customer_id,subtotal,tax_amount,total)
  VALUES('ADR064-'||gen_random_uuid(),'b2b','b2b_pending',v_cust,0,0,0) RETURNING id INTO v_hist;
 INSERT INTO public.historical_import_runs(client_key,source_system,kind,batch_reference,
   payload_hash,preview_hash,actor_id,status)
 VALUES(gen_random_uuid(),'pgtap-adr064','sales','adr064',repeat('a',64),repeat('b',64),v_actor,'applied')
 RETURNING id INTO v_run;
 INSERT INTO public.historical_import_documents(run_id,source_system,kind,source_reference,source_hash,
   source_payload,entity_id,document_date,effective_at,time_precision,account_id,total_amount)
 VALUES(v_run,'pgtap-adr064','sales','adr064-1',repeat('c',64),'{}'::jsonb,v_hist,current_date,now(),'day',
   (SELECT id FROM public.accounts LIMIT 1),0);
 PERFORM public._record_sale_stock_v1(v_prod,2,v_hist,v_actor,'Historical sale (pgTAP)');
 INSERT INTO adr064_checks SELECT 'historical B2B sale leaves display untouched',
  quantity=10 AND NOT EXISTS(SELECT 1 FROM public.display_movements WHERE reference_id=v_hist)
  FROM public.display_stock WHERE product_id=v_prod;
 INSERT INTO adr064_checks SELECT 'historical B2B sale still deducts general stock',
  current_stock=98 FROM public.products WHERE id=v_prod;

 -- 2. Commande B2B sans mouvement vitrine : la restitution ne rend rien.
 INSERT INTO public.orders(order_number,order_type,status,customer_id,subtotal,tax_amount,total)
  VALUES('ADR064-'||gen_random_uuid(),'b2b','b2b_pending',v_cust,0,0,0) RETURNING id INTO v_old;
 PERFORM public._restore_sale_stock_v1(v_prod,3,v_old,v_actor,'Legacy B2B restore (pgTAP)');
 INSERT INTO adr064_checks SELECT 'restore of a B2B order without display movement gives nothing back',
  quantity=10 AND NOT EXISTS(SELECT 1 FROM public.display_movements WHERE reference_id=v_old)
  FROM public.display_stock WHERE product_id=v_prod;

 -- 3. Retrait de 4, puis restitutions par référence de commande : 3 puis 3.
 INSERT INTO public.orders(order_number,order_type,status,customer_id,subtotal,tax_amount,total)
  VALUES('ADR064-'||gen_random_uuid(),'b2b','b2b_pending',v_cust,0,0,0) RETURNING id INTO v_new;
 PERFORM public._record_sale_stock_v1(v_prod,4,v_new,v_actor,'B2B pickup');
 INSERT INTO adr064_checks SELECT 'pickup deducts display', quantity=6
  FROM public.display_stock WHERE product_id=v_prod;
 PERFORM public._restore_sale_stock_v1(v_prod,3,gen_random_uuid(),v_actor,'Refund (pgTAP)',
  p_reference_type:='refunds',p_display_reference_id:=v_new);
 INSERT INTO adr064_checks SELECT 'restore by order reference gives back what was asked', quantity=9
  FROM public.display_stock WHERE product_id=v_prod;
 PERFORM public._restore_sale_stock_v1(v_prod,3,gen_random_uuid(),v_actor,'Refund (pgTAP)',
  p_reference_type:='refunds',p_display_reference_id:=v_new);
 INSERT INTO adr064_checks SELECT 'restore never gives back more than the pickup took', quantity=10
  AND (SELECT sum(quantity)=0 FROM public.display_movements WHERE reference_id=v_new)
  FROM public.display_stock WHERE product_id=v_prod;
END $test$;
SELECT plan((SELECT count(*)::integer FROM adr064_checks));
SELECT ok(passed,name) FROM adr064_checks;
SELECT * FROM finish();
ROLLBACK;
