-- supabase/tests/b2b_sales_recognized_at_delivery_date.test.sql
-- ADR-053 — une vente B2B entre dans les rapports de ventes à sa date de livraison.
--
-- CE QUE CETTE SUITE PROTÈGE :
-- - `recognized_sales_v2` reconnaît une commande B2B livrée à `b2b_delivered_at`,
--   qu'elle soit impayée (`b2b_pending`) ou soldée (`paid`) ;
-- - une commande B2B créée dans l'ERP et pas encore livrée n'y figure pas, même
--   payée d'avance ;
-- - une commande B2B importée, sans suivi de livraison, garde sa date de commande ;
-- - une B2B annulée reste dehors, même livrée ;
-- - la règle de caisse est inchangée : ardoise à `outstanding_at`, vente payée à
--   `paid_at` ;
-- - le rapport PB1 garde sa copie figée (B2B au jour du solde, livrée ou non) ;
-- - le rapport des ventes du jour lit toujours la projection partagée ;
-- - aucun droit direct sur la projection pour les rôles applicatifs.
--
--   T1  : B2B impayée livrée, reconnue au jour de livraison
--   T2  : B2B soldée livrée, reconnue au jour de livraison (ni commande, ni solde)
--   T3  : B2B ERP impayée non livrée, absente
--   T4  : B2B ERP payée d'avance non livrée, absente
--   T5  : B2B importée sans livraison, reconnue à la date de commande
--   T6  : B2B annulée livrée, absente
--   T7  : ardoise de caisse reconnue à outstanding_at
--   T8  : vente de caisse payée reconnue à paid_at
--   T9  : PB1 — B2B soldée livrée, toujours au jour du solde
--   T10 : PB1 — B2B payée d'avance non livrée, toujours au jour du solde
--   T11 : get_daily_sales_v5 lit la projection partagée
--   T12 : aucun droit direct sur la projection pour authenticated, anon, PUBLIC
--
-- Lancé via mcp execute_sql : le verdict sort par RAISE EXCEPTION si un test échoue,
-- et le ROLLBACK final nettoie la fixture.

BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
CREATE TEMP TABLE b2d_results(n serial, result text);
INSERT INTO b2d_results(result) SELECT plan(12);

CREATE TEMP TABLE b2d_ctx AS
SELECT o.id AS owner_id, o.auth_user_id AS owner_uid,
  (SELECT id FROM public.customers WHERE deleted_at IS NULL ORDER BY id LIMIT 1) AS customer_id,
  (SELECT id FROM public.pos_sessions ORDER BY opened_at LIMIT 1) AS session_id,
  gen_random_uuid() AS dlv_pending, gen_random_uuid() AS dlv_paid,
  gen_random_uuid() AS erp_pending, gen_random_uuid() AS erp_prepaid,
  gen_random_uuid() AS imported, gen_random_uuid() AS dlv_voided,
  gen_random_uuid() AS tab, gen_random_uuid() AS counter,
  timestamptz '2026-10-10 10:00+08' AS d_order,
  timestamptz '2026-10-11 09:00+08' AS d_tab,
  timestamptz '2026-10-14 16:00+08' AS d_dlv,
  timestamptz '2026-10-20 15:00+08' AS d_paid
FROM public.user_profiles o
WHERE o.role_code='SUPER_ADMIN' AND o.is_active AND o.deleted_at IS NULL AND o.auth_user_id IS NOT NULL
ORDER BY o.id LIMIT 1;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM b2d_ctx WHERE customer_id IS NOT NULL AND session_id IS NOT NULL) THEN
    RAISE EXCEPTION 'missing_owner_customer_or_session_fixture';
  END IF;
END $$;

INSERT INTO public.orders(id,order_number,order_type,status,subtotal,tax_amount,total,created_at,paid_at,voided_at,voided_by,void_reason,outstanding_at,customer_id,session_id,served_by,b2b_delivered_at,created_via)
SELECT dlv_pending,'PGTAP-B2D-1','b2b'::order_type,'b2b_pending'::order_status,1000,0,1000,d_order,NULL::timestamptz,NULL::timestamptz,NULL::uuid,NULL::text,NULL::timestamptz,customer_id,NULL::uuid,owner_id,d_dlv,'pos'::text FROM b2d_ctx UNION ALL
SELECT dlv_paid,   'PGTAP-B2D-2','b2b','paid',       2000,0,2000,d_order,d_paid,NULL,NULL,NULL,NULL,customer_id,NULL,owner_id,d_dlv,'pos' FROM b2d_ctx UNION ALL
SELECT erp_pending,'PGTAP-B2D-3','b2b','b2b_pending',3000,0,3000,d_order,NULL,NULL,NULL,NULL,NULL,customer_id,NULL,owner_id,NULL,'pos' FROM b2d_ctx UNION ALL
SELECT erp_prepaid,'PGTAP-B2D-4','b2b','paid',       4000,0,4000,d_order,d_paid,NULL,NULL,NULL,NULL,customer_id,NULL,owner_id,NULL,'pos' FROM b2d_ctx UNION ALL
SELECT imported,   'PGTAP-B2D-5','b2b','paid',       5000,0,5000,d_order,d_paid,NULL,NULL,NULL,NULL,customer_id,NULL,owner_id,NULL,'import' FROM b2d_ctx UNION ALL
SELECT dlv_voided, 'PGTAP-B2D-6','b2b','voided',     6000,0,6000,d_order,NULL,d_paid,owner_id,'pgtap void',NULL,customer_id,NULL,owner_id,d_dlv,'pos' FROM b2d_ctx UNION ALL
SELECT tab,        'PGTAP-B2D-7','take_out','pending_payment',7000,0,7000,d_order,NULL,NULL,NULL,NULL,d_tab,customer_id,session_id,owner_id,NULL,'pos' FROM b2d_ctx UNION ALL
SELECT counter,    'PGTAP-B2D-8','take_out','paid',  8000,0,8000,d_order,d_paid,NULL,NULL,NULL,NULL,NULL,session_id,owner_id,NULL,'pos' FROM b2d_ctx;

-- Le propriétaire voit toutes les journées : la projection n'est pas filtrée.
SELECT set_config('request.jwt.claim.sub',owner_uid::text,true),
       set_config('request.jwt.claims',jsonb_build_object('sub',owner_uid,'role','authenticated')::text,true)
FROM b2d_ctx;

INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.dlv_pending), c.d_dlv,
  'T1: an unpaid delivered B2B order is recognized at its delivery date') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.dlv_paid), c.d_dlv,
  'T2: a settled delivered B2B order is recognized at its delivery date') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT ok(
  NOT EXISTS(SELECT 1 FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.erp_pending),
  'T3: an undelivered unpaid B2B order created in the ERP is not recognized') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT ok(
  NOT EXISTS(SELECT 1 FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.erp_prepaid),
  'T4: an undelivered prepaid B2B order created in the ERP is not recognized') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.imported), c.d_order,
  'T5: an imported B2B order without delivery tracking keeps its order date') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT ok(
  NOT EXISTS(SELECT 1 FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.dlv_voided),
  'T6: a voided B2B order is not recognized, even when delivered') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.tab), c.d_tab,
  'T7: a counter tab is still recognized at outstanding_at') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.recognized_sales_v2 r WHERE r.id=c.counter), c.d_paid,
  'T8: a paid counter sale is still recognized at paid_at') FROM b2d_ctx c;

INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.pb1_recognized_sales_v1 r WHERE r.id=c.dlv_paid), c.d_paid,
  'T9: PB1 keeps its frozen rule — a settled delivered B2B order counts on its settlement day') FROM b2d_ctx c;
INSERT INTO b2d_results(result) SELECT is(
  (SELECT r.recognized_at FROM reporting_private.pb1_recognized_sales_v1 r WHERE r.id=c.erp_prepaid), c.d_paid,
  'T10: PB1 keeps its frozen rule — an undelivered prepaid B2B order counts on its settlement day') FROM b2d_ctx c;

INSERT INTO b2d_results(result) SELECT ok(
  (SELECT prosrc FROM pg_proc WHERE oid = 'public.get_daily_sales_v5(text,text)'::regprocedure) ~ 'recognized_sales_v2',
  'T11: the daily sales report reads the shared projection');

INSERT INTO b2d_results(result) SELECT ok(
  NOT has_table_privilege('authenticated','reporting_private.recognized_sales_v2','SELECT')
  AND NOT has_table_privilege('anon','reporting_private.recognized_sales_v2','SELECT')
  AND NOT has_table_privilege('public','reporting_private.recognized_sales_v2','SELECT'),
  'T12: no direct privilege on the shared projection for authenticated, anon or PUBLIC');

INSERT INTO b2d_results(result) SELECT * FROM finish();
DO $$ BEGIN
  IF num_failed() > 0 THEN
    RAISE EXCEPTION 'b2b_sales_recognized_at_delivery_date: % failed — %', num_failed(),
      (SELECT string_agg(result, ' | ' ORDER BY n) FROM b2d_results WHERE result LIKE 'not ok%');
  END IF;
END $$;
SELECT result FROM b2d_results ORDER BY n;
ROLLBACK;
