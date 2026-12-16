-- adjust_b2b_balance_v5 : une baisse de créance est imputée sur les factures
-- ouvertes (la plus ancienne d'abord) ; reconcile_b2b_balance_v1 ne voit aucun écart.
-- Auth simulée via request.jwt.claim.sub (EMP000, SUPER_ADMIN). Fixtures propres.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(21);

SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
UPDATE user_profiles SET pin_hash = hash_pin('112233'), locked_until = NULL, failed_login_attempts = 0
 WHERE employee_code = 'EMP000';

CREATE TEMP TABLE baa(k text PRIMARY KEY, id uuid, r jsonb);
INSERT INTO baa(k, id) VALUES ('cat', gen_random_uuid()), ('product', gen_random_uuid()),
  ('cust', gen_random_uuid()), ('key', gen_random_uuid());
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BAA category', 'baa-' || id::text, 'retail' FROM baa WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BAA-' || left(id::text, 8), 'BAA product',
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM baa WHERE k='product';
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BAA customer', 'b2b', (SELECT id FROM baa WHERE k='cat'), NULL FROM baa WHERE k='cust';
INSERT INTO baa(k, id)
SELECT 'inv' || n, (create_b2b_order_v12((SELECT id FROM baa WHERE k='cust'), jsonb_build_array(jsonb_build_object(
  'product_id', (SELECT id FROM baa WHERE k='product'), 'quantity', 1)), NULL, NULL, gen_random_uuid())->>'order_id')::uuid
FROM generate_series(1, 3) n;
-- Dans une transaction now() est figé : l'ancienneté des factures est posée à la main.
UPDATE orders o SET created_at = now() - make_interval(days => 10 - substr(b.k, 4)::int)
  FROM baa b WHERE b.k LIKE 'inv%' AND o.id = b.id;

SELECT ok(to_regprocedure('public.adjust_b2b_balance_v4(uuid,numeric,text,text,uuid,uuid,text)') IS NULL
  AND NOT has_function_privilege('anon', 'public.adjust_b2b_balance_v5(uuid,numeric,text,text,uuid,uuid,text)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.adjust_b2b_balance_v5(uuid,numeric,text,text,uuid,uuid,text)', 'EXECUTE'),
  'v4 dropped; v5 executable by authenticated only');

-- Baisse de 150 000 : facture 1 soldée, facture 2 à moitié.
UPDATE baa SET r = adjust_b2b_balance_v5((SELECT id FROM baa WHERE k='cust'), -150000, 'Goodwill write-off', '112233', id)
 WHERE k = 'key';
SELECT is((SELECT (r->>'balance_after')::numeric FROM baa WHERE k='key'), 150000::numeric, 'balance decreases by the adjustment');
SELECT is((SELECT amount_applied FROM b2b_payment_allocations WHERE invoice_id=(SELECT id FROM baa WHERE k='inv1')),
  100000::numeric, 'the oldest invoice is covered first');
SELECT is((SELECT amount_applied FROM b2b_payment_allocations WHERE invoice_id=(SELECT id FROM baa WHERE k='inv2')),
  50000::numeric, 'the remainder goes to the next invoice');
SELECT is((SELECT count(*) FROM b2b_payment_allocations WHERE invoice_id=(SELECT id FROM baa WHERE k='inv3')),
  0::bigint, 'the newest invoice is untouched');
SELECT is((SELECT status::text FROM orders WHERE id=(SELECT id FROM baa WHERE k='inv1')), 'paid',
  'a fully covered invoice is settled');
SELECT ok((SELECT count(*) = 2 AND bool_and(adjustment_id = (SELECT (r->>'adjustment_id')::uuid FROM baa WHERE k='key') AND payment_id IS NULL)
  FROM b2b_payment_allocations WHERE adjustment_id IS NOT NULL
   AND invoice_id IN (SELECT id FROM baa WHERE k LIKE 'inv%')), 'allocations point to the adjustment, not to a payment');
SELECT is((SELECT reference_id FROM journal_entries WHERE id=(SELECT (r->>'je_id')::uuid FROM baa WHERE k='key')),
  (SELECT (r->>'adjustment_id')::uuid FROM baa WHERE k='key'), 'the adjustment entry references the adjustment');
SELECT ok((SELECT NOT has_drift FROM reconcile_b2b_balance_v1((SELECT id FROM baa WHERE k='cust'))),
  'no drift between balance cache and open invoices');
SELECT is((SELECT sum(outstanding) FROM view_b2b_invoices WHERE customer_id=(SELECT id FROM baa WHERE k='cust')),
  150000::numeric, 'open invoices show the reduced amount due');

-- Rejeu et refus.
SELECT ok((adjust_b2b_balance_v5((SELECT id FROM baa WHERE k='cust'), -150000, 'Goodwill write-off', '112233',
  (SELECT id FROM baa WHERE k='key'))->>'idempotent_replay')::boolean, 'same key replays the adjustment');
SELECT throws_ok(format($$SELECT adjust_b2b_balance_v5(%L, -20000, 'Goodwill write-off', '112233', %L)$$,
  (SELECT id FROM baa WHERE k='cust'), (SELECT id FROM baa WHERE k='key')),
  'P0001', 'idempotency_key_reused', 'same key with another amount is refused');

-- Hausse : aucune facture support, refusée tant que la règle métier n'est pas tranchée.
SELECT throws_ok(format($$SELECT adjust_b2b_balance_v5(%L, 30000, 'Late fee', '112233', gen_random_uuid())$$,
  (SELECT id FROM baa WHERE k='cust')),
  'P0001', 'adjustment_increase_not_supported', 'an increase of what the customer owes is refused');
SELECT is((SELECT b2b_current_balance FROM customers WHERE id=(SELECT id FROM baa WHERE k='cust'))
  || '/' || (SELECT count(*) FROM b2b_balance_adjustments WHERE customer_id=(SELECT id FROM baa WHERE k='cust')),
  '150000.00/1', 'a refused increase changes neither the balance nor the adjustments');
SELECT throws_ok(format($$INSERT INTO b2b_balance_adjustments(customer_id, delta, reason, journal_entry_id, created_by)
  SELECT %L, 30000, 'Direct increase', journal_entry_id, created_by FROM b2b_balance_adjustments WHERE id = %L$$,
  (SELECT id FROM baa WHERE k='cust'), (SELECT (r->>'adjustment_id')::uuid FROM baa WHERE k='key')),
  '23514', NULL, 'the adjustment table only holds decreases');
-- Cache de solde au-dessus des factures ouvertes (écart simulé) : c'est la règle d'imputation qui refuse.
UPDATE customers SET b2b_current_balance = b2b_current_balance + 30000 WHERE id = (SELECT id FROM baa WHERE k='cust');
SELECT throws_ok(format($$SELECT adjust_b2b_balance_v5(%L, -150001, 'Too large write-off', '112233', gen_random_uuid())$$,
  (SELECT id FROM baa WHERE k='cust')),
  'P0011', 'adjustment_exceeds_open_invoices (open: 150000.00, amount: 150001.00)', 'a decrease above the open invoices is refused, even when the balance allows it');
UPDATE customers SET b2b_current_balance = b2b_current_balance - 30000 WHERE id = (SELECT id FROM baa WHERE k='cust');

-- Une facture couverte par un ajustement ne s'annule pas, avec son propre motif.
SELECT throws_ok(format($$SELECT cancel_b2b_order_v7(%L, 'Customer cancelled the order', '112233', gen_random_uuid())$$,
  (SELECT id FROM baa WHERE k='inv2')), 'P0011', 'order_has_adjustments', 'an invoice partly covered by an adjustment cannot be cancelled');

-- Invariants.
SELECT throws_ok(format($$INSERT INTO b2b_payment_allocations(invoice_id, amount_applied) VALUES (%L, 1)$$,
  (SELECT id FROM baa WHERE k='inv3')), '23514', NULL, 'an allocation needs exactly one source');
SET CONSTRAINTS ALL IMMEDIATE;
SELECT throws_ok(format($$DELETE FROM b2b_payment_allocations WHERE invoice_id = %L$$, (SELECT id FROM baa WHERE k='inv2')),
  'P0011', NULL, 'an adjustment cannot lose its allocations');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='public.b2b_balance_adjustments'::regclass)
  AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_balance_adjustments' AND policyname='pin_session_required' AND permissive='RESTRICTIVE')
  AND EXISTS (SELECT 1 FROM pg_policies WHERE tablename='b2b_balance_adjustments' AND policyname='b2b_balance_adjustments_read' AND qual LIKE '%b2b.read%'),
  'adjustments are readable with b2b.read and a PIN session only');
SELECT ok(NOT has_table_privilege('authenticated', 'public.b2b_balance_adjustments', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.b2b_balance_adjustments', 'UPDATE')
  AND NOT has_table_privilege('anon', 'public.b2b_balance_adjustments', 'SELECT'),
  'adjustments are written only through the RPC');

SELECT * FROM finish();
ROLLBACK;
