-- Every recognized sale belongs to one bucket in every attribution mode; drilldowns use the same recognized date.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(11);
SET LOCAL session_replication_role=replica;

CREATE TEMP TABLE staff_attribution_fixture AS
SELECT u.id cashier, u.auth_user_id owner_uid,
  (SELECT w.id FROM user_profiles w WHERE w.id<>u.id AND w.deleted_at IS NULL ORDER BY (w.role_code='WAITER') DESC,w.id LIMIT 1) waiter,
  (SELECT id FROM pos_sessions ORDER BY opened_at LIMIT 1) session_id
FROM user_profiles u
WHERE u.role_code='SUPER_ADMIN' AND u.is_active AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
ORDER BY u.id LIMIT 1;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM staff_attribution_fixture WHERE waiter IS NOT NULL AND session_id IS NOT NULL) THEN
    RAISE EXCEPTION 'missing staff attribution fixture';
  END IF;
END $$;
SELECT set_config('request.jwt.claim.sub',owner_uid::text,true),
       set_config('request.jwt.claims',jsonb_build_object('sub',owner_uid,'role','authenticated')::text,true)
FROM staff_attribution_fixture;

-- Created the previous day; financially recognized on the selected day.
INSERT INTO orders (order_number, order_type, status, subtotal, tax_amount, total, created_at, paid_at, table_number, session_id, served_by, waiter_id)
SELECT 'PGTAP-SA-A','dine_in'::order_type,'paid'::order_status,31000,0,31000,'2026-10-19 11:00+08'::timestamptz,'2026-10-20 12:00+08'::timestamptz,'PGTAP-STAFF',session_id,cashier,waiter FROM staff_attribution_fixture
UNION ALL
SELECT 'PGTAP-SA-B','dine_in','paid',72000,0,72000,'2026-10-19 11:00+08','2026-10-20 12:00+08','PGTAP-STAFF',session_id,cashier,NULL FROM staff_attribution_fixture
UNION ALL
SELECT 'PGTAP-SA-C','dine_in','paid',15000,0,15000,'2026-10-19 11:00+08','2026-10-20 12:00+08','PGTAP-STAFF',session_id,waiter,waiter FROM staff_attribution_fixture
UNION ALL
SELECT 'PGTAP-SA-D','dine_in','paid',9000,0,9000,'2026-10-19 11:00+08','2026-10-20 12:00+08','PGTAP-STAFF',session_id,NULL,NULL FROM staff_attribution_fixture;

CREATE TEMP TABLE staff_attribution_results AS
SELECT m.mode,r.* FROM unnest(ARRAY['sales','waiter','cashier']) m(mode)
CROSS JOIN LATERAL get_sales_by_staff_v7('2026-10-20','2026-10-20',jsonb_build_object('attribution',m.mode,'table_number','PGTAP-STAFF')) r;

SELECT ok((SELECT bool_and(n=4 AND amount=127000) FROM (SELECT mode,sum(order_count) n,sum(total) amount FROM staff_attribution_results GROUP BY 1) q),'Each of the three views totals four orders and 127000');
SELECT is((SELECT total FROM staff_attribution_results r,staff_attribution_fixture f WHERE r.mode='sales' AND r.staff_id=f.waiter),46000::numeric,'Commercial attribution prefers recorded waiter');
SELECT is((SELECT total FROM staff_attribution_results r,staff_attribution_fixture f WHERE r.mode='sales' AND r.staff_id=f.cashier),72000::numeric,'Commercial attribution falls back to cashier only when no waiter');
SELECT is((SELECT total FROM staff_attribution_results WHERE mode='sales' AND staff_id IS NULL),9000::numeric,'Both absent explicitly unassigned');
SELECT is((SELECT total FROM staff_attribution_results WHERE mode='waiter' AND staff_id IS NULL),81000::numeric,'Waiter mode reports no waiter rather than reassigning');
SELECT is((SELECT total FROM staff_attribution_results r,staff_attribution_fixture f WHERE r.mode='cashier' AND r.staff_id=f.cashier),103000::numeric,'Cashier mode preserves cashier attribution');
SELECT is((SELECT count(*) FROM get_sales_by_staff_v7('2026-10-19','2026-10-19','{"table_number":"PGTAP-STAFF"}')),0::bigint,'Created date does not recognize a sale before payment');
SELECT is((SELECT total FROM get_sales_by_staff_v7('2026-10-20','2026-10-20','{"table_number":"PGTAP-STAFF"}') WHERE staff_id=(SELECT waiter FROM staff_attribution_fixture)),46000::numeric,'Default attribution is commercial');
WITH r AS (
 SELECT get_orders_list_v9('2026-10-20','2026-10-20',jsonb_build_object('sales_staff_id',waiter,'sales_attribution','sales','table_number','PGTAP-STAFF')) j FROM staff_attribution_fixture
)
SELECT ok((SELECT jsonb_array_length(j->'lines')=2 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j->'lines') x WHERE x->>'waiter_id' IS NULL OR NOT x ? 'served_by_name') FROM r),'Drilldown returns sales on recognized date, with separate waiter/cashier');
WITH r AS (
 SELECT get_orders_counters_v7('2026-10-20','2026-10-20','{"sales_staff_id":"unassigned","sales_attribution":"waiter","table_number":"PGTAP-STAFF"}') j
)
SELECT ok((SELECT (j->'total'->>'count')::int=2 AND (j->'total'->>'amount')::numeric=81000 FROM r),'Unassigned drilldown counters preserve the waiter group');
SELECT ok(NOT has_function_privilege('anon','public.get_sales_by_staff_v7(date,date,jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.get_orders_list_v9(text,text,jsonb,integer,text,text,text,uuid)','EXECUTE')
  AND NOT has_function_privilege('anon','public.get_orders_counters_v7(text,text,jsonb)','EXECUTE'),'No anonymous access');
SELECT * FROM finish();
ROLLBACK;
