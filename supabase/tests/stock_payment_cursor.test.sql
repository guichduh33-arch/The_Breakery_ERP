-- Régression P0. Le premier lot du curseur PL/pgSQL contient dix lignes.
-- Le paiement doit conserver le multiensemble des lignes, même après rejeu.
BEGIN;
SET LOCAL enable_hashjoin = off;
SET LOCAL enable_mergejoin = off;
SELECT plan(2);

CREATE FUNCTION pg_temp.check_sale_cursor(deferred_sale boolean)
RETURNS void LANGUAGE plpgsql AS $test$
DECLARE
  actor uuid;
  shift_id uuid;
  customer uuid;
  ticket uuid;
  attempt uuid;
  products_list uuid[];
  n integer;
  pass integer;
  result jsonb;
  due numeric;
  fixture_user constant uuid := '00000000-0000-0000-0000-000000000002';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', fixture_user::text, true);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',fixture_user)::text, true);
  SELECT id INTO STRICT actor FROM public.user_profiles
   WHERE auth_user_id = fixture_user AND is_active AND deleted_at IS NULL;
  INSERT INTO public.pos_sessions(opened_by,opening_cash,status)
    VALUES(actor,0,'open') RETURNING id INTO shift_id;
  INSERT INTO public.customers(name,retail_credit_limit)
    VALUES('Synthetic sale cursor',1000000) RETURNING id INTO customer;
  WITH created AS (
    INSERT INTO public.products(sku,name,category_id,retail_price,product_type,
                                current_stock,track_inventory,deduct_stock,unit,cost_price)
    SELECT 'SYN-'||gen_random_uuid(),'Synthetic sale cursor',
           (SELECT id FROM public.categories LIMIT 1),1000,'finished',500,true,true,'pcs',0
      FROM generate_series(1,61) RETURNING id
  ) SELECT array_agg(id ORDER BY id) INTO products_list FROM created;

  FOREACH n IN ARRAY ARRAY[3,9,10,11,12,18,19,20,21,61] LOOP
    attempt := gen_random_uuid();
    due := 1000 * (n + 4 + CASE n WHEN 3 THEN 4 WHEN 18 THEN 1 ELSE 5 END);
    INSERT INTO public.orders(order_number,order_type,status,created_via,session_id,served_by,
                              sent_to_kitchen_at,subtotal,tax_amount,total)
      VALUES('SYN-'||gen_random_uuid(),'take_out','pending_payment','pos',shift_id,actor,
             now(),due,0,due) RETURNING id INTO ticket;
    INSERT INTO public.order_items(order_id,product_id,name_snapshot,unit_price,quantity,line_total,
                                   kitchen_status,is_locked,sent_to_kitchen_at,modifiers)
    SELECT ticket, products_list[CASE WHEN i=n OR (n=18 AND i=11) THEN 1 ELSE i END],
           'Synthetic sale cursor',1000,q,1000*q,'pending',true,now(),'[]'
      FROM generate_series(1,n) i
      CROSS JOIN LATERAL (SELECT CASE WHEN i=2 THEN 5 WHEN n=18 AND i=n THEN 2
        WHEN n=18 THEN 1 WHEN i=1 OR (n=3 AND i=n) THEN 3 WHEN i=n THEN 4 ELSE 1 END AS q) qty
      ORDER BY i;
    -- Deux mouvements fractionnaires distincts, sans modifier le prix du ticket.
    IF n=12 THEN
      UPDATE public.order_items SET modifier_ingredients_deducted=jsonb_build_array(
        jsonb_build_object('product_id',products_list[2],'qty_base',0.125,'unit','pcs',
                           'group_name','SYN','option_label','Extra'))
        WHERE order_id=ticket AND product_id=products_list[1];
    END IF;
    FOR pass IN 1..2 LOOP
      IF deferred_sale THEN
        result := public.defer_pos_order_v6(ticket,customer,shift_id,attempt);
      ELSE
        result := public.pay_existing_order_v27(p_order_id=>ticket,p_session_id=>shift_id,
          p_idempotency_key=>attempt,p_payment=>jsonb_build_object('method','cash',
          'amount',due,'cash_received',due,'change_given',0));
      END IF;
      IF (result->>'total')::numeric IS DISTINCT FROM due
         OR (result->>'idempotent_replay')::boolean IS DISTINCT FROM (pass=2) THEN
        RAISE EXCEPTION 'unexpected sale or replay for % lines, pass %',n,pass;
      END IF;
      IF EXISTS (
        WITH expected AS (SELECT product_id,-quantity AS qty FROM public.order_items WHERE order_id=ticket
                          UNION ALL SELECT products_list[2],-0.125 FROM generate_series(1,2) WHERE n=12),
             actual AS (SELECT product_id,quantity AS qty FROM public.stock_movements
                         WHERE reference_id=ticket AND movement_type='sale')
        (TABLE expected EXCEPT ALL TABLE actual) UNION ALL (TABLE actual EXCEPT ALL TABLE expected)
      ) THEN RAISE EXCEPTION 'movement mismatch for % lines, pass %',n,pass; END IF;
    END LOOP;
  END LOOP;
  IF EXISTS (SELECT FROM public.products p WHERE p.id=ANY(products_list)
      AND p.current_stock IS DISTINCT FROM 500-(CASE WHEN p.id=products_list[2] THEN 0.25 ELSE 0 END)
        -(SELECT coalesce(sum(oi.quantity),0)
        FROM public.order_items oi WHERE oi.product_id=p.id)) THEN
    RAISE EXCEPTION 'stock and ordered quantities disagree';
  END IF;
  -- Annuler aussi le shift synthétique avant le deuxième scénario.
  RAISE EXCEPTION USING ERRCODE='Z9001', MESSAGE='fixture_complete';
EXCEPTION WHEN SQLSTATE 'Z9001' THEN
  IF SQLERRM <> 'fixture_complete' THEN RAISE; END IF;
END
$test$;
SELECT lives_ok('SELECT pg_temp.check_sale_cursor(false)', 'Paiement et rejeu sans ligne perdue');
SELECT lives_ok('SELECT pg_temp.check_sale_cursor(true)', 'Ardoise et rejeu sans ligne perdue');
SELECT * FROM finish();
ROLLBACK;
