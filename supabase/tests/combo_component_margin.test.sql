BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(7);
SET LOCAL session_replication_role=replica;
INSERT INTO products (id,sku,name,category_id,retail_price,product_type,track_inventory,combo_base_price,cost_price,unit)
VALUES
 ('f0000000-0000-4000-8000-000000000001','TEST-COMBO-MARGIN','Cost test combo',(SELECT id FROM categories LIMIT 1),50000,'combo',false,50000,0,'pcs'),
 ('f0000000-0000-4000-8000-000000000002','TEST-COMBO-MARGIN-A','Cost test A',(SELECT id FROM categories LIMIT 1),20000,'finished',true,NULL,4000,'pcs'),
 ('f0000000-0000-4000-8000-000000000003','TEST-COMBO-MARGIN-B','Cost test B',(SELECT id FROM categories LIMIT 1),20000,'finished',true,NULL,6000,'pcs'),
 ('f0000000-0000-4000-8000-000000000004','TEST-COMBO-MARGIN-C','Cost test C',(SELECT id FROM categories LIMIT 1),20000,'finished',true,NULL,0,'pcs');
SELECT is((SELECT known_cost FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000001',2,
 '[{"product_id":"f0000000-0000-4000-8000-000000000002","quantity":2},{"product_id":"f0000000-0000-4000-8000-000000000003","quantity":1}]',NULL,
 '[{"product_id":"f0000000-0000-4000-8000-000000000002","qty_base":0.5}]')),30000::numeric,
 'Component quantity multiplied by combo quantity; recorded extras already line-level');
SELECT ok((SELECT NOT no_cost FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000001',1,
 '[{"product_id":"f0000000-0000-4000-8000-000000000002","quantity":1}]',NULL,NULL)), 'Complete composition is costed');
SELECT ok((SELECT no_cost FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000001',1,'[]',NULL,NULL)), 'Missing historical composition explicitly incomplete');
SELECT ok((SELECT no_cost AND known_cost=4000 FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000001',1,
 '[{"product_id":"f0000000-0000-4000-8000-000000000002","quantity":1},{"product_id":"f0000000-0000-4000-8000-000000000004","quantity":1}]',NULL,NULL)), 'Preserve known partial cost, flag zero-cost component');
SELECT ok((SELECT no_cost FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000001',1,'[{"quantity":"bad","product_id":"invalid"}]',NULL,NULL)), 'Malformed legacy data cannot raise a numeric cast error');
SELECT ok((SELECT NOT no_cost AND known_cost=12000 FROM reporting_private.sale_line_cost_v1(
 'f0000000-0000-4000-8000-000000000002',3,NULL,NULL,NULL)), 'Ordinary products retain quantity times WAC');
SELECT ok(NOT has_function_privilege('anon','public.get_pos_margin_v5(date,date)','EXECUTE') AND
 NOT has_function_privilege('anon','public.get_gross_margin_by_product_v7(text,text,uuid)','EXECUTE') AND
 NOT has_function_privilege('authenticated','reporting_private.sale_line_cost_v1(uuid,numeric,jsonb,jsonb,jsonb)','EXECUTE'), 'No anonymous financial read or direct authenticated helper execution');
SELECT * FROM finish();
ROLLBACK;
