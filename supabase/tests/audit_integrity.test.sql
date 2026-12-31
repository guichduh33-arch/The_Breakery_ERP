-- Intégrité du journal d'activité (constat du 2026-12-30) : registres en ajout
-- seul, écritures directes du catalogue tracées, remises de ligne chiffrées,
-- auteur POS réel, changements de rôle et ancien palier visibles.
-- DEV, BEGIN … ROLLBACK.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(23);

CREATE TEMP TABLE ai(k text PRIMARY KEY, id uuid);
GRANT SELECT ON ai TO authenticated;
DO $$
DECLARE v_p uuid; v_a uuid; v_s uuid; v_prod uuid := gen_random_uuid(); v_n uuid; v_r jsonb; v_d uuid := gen_random_uuid();
BEGIN
  SELECT id, auth_user_id INTO STRICT v_p, v_a FROM user_profiles
   WHERE role_code='SUPER_ADMIN' AND is_active AND deleted_at IS NULL AND auth_user_id IS NOT NULL ORDER BY created_at LIMIT 1;
  PERFORM pg_temp.authenticate_pin(v_a);
  INSERT INTO ai VALUES ('profile', v_p), ('product', v_prod), ('category', gen_random_uuid()), ('device', v_d),
    ('own', gen_random_uuid()), ('forged', gen_random_uuid()), ('trace', gen_random_uuid());
  INSERT INTO ai SELECT 'other', id FROM user_profiles WHERE id<>v_p AND deleted_at IS NULL ORDER BY created_at LIMIT 1;
  INSERT INTO categories(id,name,slug) VALUES ((SELECT id FROM ai WHERE k='category'),'Audit integrity','audit-integrity-'||left(v_d::text,8));
  INSERT INTO products(id,sku,name,category_id,retail_price,cost_price,unit,current_stock)
   VALUES (v_prod,'TST-AI-'||left(v_prod::text,8),'Audit integrity',(SELECT id FROM ai WHERE k='category'),20000,7000,'pcs',100);
  INSERT INTO audit_logs(actor_id,action,entity_type,entity_id) VALUES (v_p,'test.integrity','test',(SELECT id FROM ai WHERE k='trace'));
  INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,metadata)
   VALUES (v_p,'user.role_change','user_role',(SELECT id FROM ai WHERE k='other'),'{"old_role":"CASHIER","new_role":"MANAGER","reason":"pgTAP integrity"}');
  INSERT INTO pos_devices(id,device_token,label) VALUES (v_d,gen_random_uuid()::text,'Integrity');
  INSERT INTO pos_events(client_event_id,event_type,occurred_at,recorded_at,device_id,actor_id,synced_by,order_id) VALUES
   (gen_random_uuid(),'item_added',now(),now(),v_d,v_p,v_a,(SELECT id FROM ai WHERE k='own')),
   (gen_random_uuid(),'item_added',now()-interval '3 hours',now(),v_d,(SELECT id FROM ai WHERE k='other'),v_a,(SELECT id FROM ai WHERE k='forged'));
  SELECT id INTO v_s FROM pos_sessions WHERE status='open' AND opened_by=v_p ORDER BY opened_at DESC LIMIT 1;
  IF v_s IS NULL THEN INSERT INTO pos_sessions(opened_by,opening_cash,status) VALUES (v_p,0,'open') RETURNING id INTO v_s; END IF;
  INSERT INTO discount_authorizations(manager_profile_id) VALUES (v_p) RETURNING id INTO v_n;
  v_r := complete_order_with_payment_v33(p_session_id:=v_s, p_order_type:='take_out'::order_type,
    p_items:=jsonb_build_array(
      jsonb_build_object('product_id',v_prod,'quantity',1,'unit_price',20000,'discount_amount',4000,'discount_type','fixed_amount','discount_value',4000,'discount_reason','pgTAP line'),
      jsonb_build_object('product_id',v_prod,'quantity',1,'unit_price',20000)),
    p_payment:=jsonb_build_object('method','cash','amount',36000,'cash_received',36000),
    p_discount_authorized_by:=v_p, p_discount_auth_id:=v_n);
  INSERT INTO ai VALUES ('order',(v_r->>'order_id')::uuid);
END $$;

-- 1. Registres en ajout seul, même pour le propriétaire des tables.
SELECT throws_ok($$UPDATE audit_logs SET action='x' WHERE entity_id=(SELECT id FROM ai WHERE k='trace')$$, '0A000', NULL, 'audit_logs refuse UPDATE');
SELECT throws_ok($$DELETE FROM audit_logs WHERE entity_id=(SELECT id FROM ai WHERE k='trace')$$, '0A000', NULL, 'audit_logs refuse DELETE');
SELECT throws_ok($$UPDATE stock_movements SET reason='x' WHERE product_id=(SELECT id FROM ai WHERE k='product')$$, '0A000', NULL, 'stock_movements refuse UPDATE');
SELECT throws_ok($$DELETE FROM stock_movements WHERE product_id=(SELECT id FROM ai WHERE k='product')$$, '0A000', NULL, 'stock_movements refuse DELETE');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgfoid='block_ledger_mutation_v1()'::regprocedure AND tgenabled='O' AND tgparentid=0
  AND tgrelid IN ('audit_logs'::regclass,'stock_movements'::regclass,'customer_store_credit_ledger'::regclass)), 6, 'lignes et TRUNCATE couverts sur les trois registres');
SELECT is((SELECT count(*)::int FROM pg_trigger WHERE tgfoid='block_ledger_mutation_v1()'::regprocedure AND tgrelid='pos_events'::regclass), 1, 'pos_events refuse TRUNCATE');
SELECT is((SELECT count(*)::int FROM unnest(ARRAY['audit_logs','stock_movements','customer_store_credit_ledger','pos_events','journal_entries','journal_entry_lines','order_payments']) t,
  unnest(ARRAY['UPDATE','DELETE','TRUNCATE']) p WHERE has_table_privilege('service_role',t,p)), 0, 'service_role ne modifie plus les registres');
SELECT ok(has_table_privilege('service_role','audit_logs','INSERT'), 'service_role peut toujours ajouter une trace');

-- 2. Écriture directe du catalogue.
SET LOCAL ROLE authenticated;
UPDATE products SET name='Audit integrity renamed' WHERE id=(SELECT id FROM ai WHERE k='product');
UPDATE categories SET name='Audit integrity renamed' WHERE id=(SELECT id FROM ai WHERE k='category');
RESET ROLE;
SELECT is((SELECT payload#>>'{before,name}'||' > '||(payload#>>'{after,name}') FROM audit_logs WHERE action='product.update' AND entity_id=(SELECT id FROM ai WHERE k='product')),
  'Audit integrity > Audit integrity renamed', 'modification directe de produit tracée avec avant et après');
SELECT is((SELECT actor_id FROM audit_logs WHERE action='product.update' AND entity_id=(SELECT id FROM ai WHERE k='product')), (SELECT id FROM ai WHERE k='profile'), 'auteur en user_profiles.id');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action='category.update' AND entity_id=(SELECT id FROM ai WHERE k='category')), 1, 'modification directe de catégorie tracée');
UPDATE products SET name='Owner path' WHERE id=(SELECT id FROM ai WHERE k='product');
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action='product.update' AND entity_id=(SELECT id FROM ai WHERE k='product')), 1, 'une écriture portée par une RPC ne double pas la trace');

-- 3. Remise de ligne.
SELECT is((SELECT count(*)::int FROM audit_logs WHERE action='order.line_discount' AND entity_id=(SELECT id FROM ai WHERE k='order')), 1, 'seule la ligne remisée est tracée');
SELECT is((SELECT (metadata->>'discount_amount')::numeric FROM audit_logs WHERE action='order.line_discount' AND entity_id=(SELECT id FROM ai WHERE k='order')), 4000::numeric, 'montant de la remise');
SELECT is((SELECT metadata->>'authorized_by' FROM audit_logs WHERE action='order.line_discount' AND entity_id=(SELECT id FROM ai WHERE k='order')), (SELECT id::text FROM ai WHERE k='profile'), 'autorisateur');

-- 4. Auteur réel et retard d'un geste POS, lus sous les droits d'un client.
SET LOCAL ROLE authenticated;
SELECT is((SELECT metadata->>'author_mismatch' FROM get_activity_logs_v5(p_entity_id:=(SELECT id FROM ai WHERE k='forged'))), 'true', 'auteur déclaré différent du compte émetteur : signalé');
SELECT isnt((SELECT metadata->>'sent_by_name' FROM get_activity_logs_v5(p_entity_id:=(SELECT id FROM ai WHERE k='forged'))), NULL, 'nom du compte émetteur');
SELECT is((SELECT (metadata->>'sync_delay_minutes')::int FROM get_activity_logs_v5(p_entity_id:=(SELECT id FROM ai WHERE k='forged'))), 180, 'délai de réception');
SELECT is((SELECT metadata ? 'author_mismatch' FROM get_activity_logs_v5(p_entity_id:=(SELECT id FROM ai WHERE k='own'))), false, 'geste ordinaire : aucun signal');

-- 5. Changement de rôle.
SELECT is((SELECT c->>'role_code' FROM jsonb_array_elements(get_permission_changes_v4(current_date::text,current_date::text)->'changes') c
  WHERE c->>'action'='user.role_change' AND c#>>'{detail,reason}'='pgTAP integrity'), 'MANAGER', 'changement de rôle présent, nouveau rôle lisible');
RESET ROLE;

-- 6. Palier de dépense : ancienne et nouvelle valeur.
INSERT INTO ai SELECT 'threshold', set_expense_threshold_v5(NULL, NULL, 900000000001, 900000000002, '[{"role_codes":["SUPER_ADMIN"],"label":"Owner"}]');
SELECT set_expense_threshold_v5((SELECT id FROM ai WHERE k='threshold'), NULL, 900000000001, 900000000009, '[{"role_codes":["SUPER_ADMIN"],"label":"Owner"}]');
SELECT is((SELECT payload#>>'{before,amount_max}'||' > '||(payload#>>'{after,amount_max}') FROM audit_logs WHERE action='expense_threshold.updated' AND entity_id=(SELECT id FROM ai WHERE k='threshold')),
  '900000000002.00 > 900000000009', 'palier : avant et après');
SELECT is((SELECT payload FROM audit_logs WHERE action='expense_threshold.created' AND entity_id=(SELECT id FROM ai WHERE k='threshold')), NULL, 'création : pas de valeur antérieure');

-- 7. Droits.
SELECT is((SELECT count(*)::int FROM pg_proc WHERE oid IN ('get_activity_logs_v5(text,integer,uuid,text,text,uuid,text,text)'::regprocedure,
  'get_permission_changes_v4(text,text)'::regprocedure,'set_expense_threshold_v5(uuid,uuid,numeric,numeric,jsonb)'::regprocedure,
  'audit_line_discount_v1()'::regprocedure,'block_ledger_mutation_v1()'::regprocedure) AND has_function_privilege('anon',oid,'EXECUTE')), 0, 'anon exclu');

SELECT * FROM finish();
ROLLBACK;
