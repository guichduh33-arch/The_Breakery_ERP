-- Annulation d'un règlement B2B (void_b2b_payment_v1) : contre-passation,
-- factures rouvertes, solde et avoir restaurés, rapprochement bancaire bloquant.
-- Auth simulée via request.jwt.claim.sub (EMP000, SUPER_ADMIN). Fixtures propres.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(27);

SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
UPDATE user_profiles SET pin_hash = hash_pin('112233'), locked_until = NULL, failed_login_attempts = 0
 WHERE employee_code = 'EMP000';

CREATE TEMP TABLE bpv(k text PRIMARY KEY, id uuid, r jsonb);
INSERT INTO bpv(k, id) VALUES ('cat', gen_random_uuid()), ('product', gen_random_uuid()),
  ('cust', gen_random_uuid()), ('credit', gen_random_uuid()), ('rec', gen_random_uuid()),
  ('mgr_auth', gen_random_uuid()), ('mgr', gen_random_uuid()), ('key', gen_random_uuid());
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BPV category', 'bpv-' || id::text, 'retail' FROM bpv WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BPV-' || left(id::text, 8), 'BPV product',
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM bpv WHERE k='product';
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BPV ' || k, 'b2b', (SELECT id FROM bpv WHERE k='cat'), NULL FROM bpv WHERE k IN ('cust','credit','rec');
-- Deux factures de 100 000 pour le client principal, une pour les deux autres.
INSERT INTO bpv(k, id)
SELECT c.k || '_inv' || n, (create_b2b_order_v12(c.id, jsonb_build_array(jsonb_build_object('product_id',
  (SELECT id FROM bpv WHERE k='product'), 'quantity', 1)), NULL, NULL, gen_random_uuid())->>'order_id')::uuid
FROM bpv c CROSS JOIN generate_series(1, 2) n
WHERE c.k = 'cust' OR (c.k IN ('credit','rec') AND n = 1);
-- Profil MANAGER sans b2b.payment.void.
INSERT INTO auth.users(id) SELECT id FROM bpv WHERE k='mgr_auth';
INSERT INTO user_profiles(id, auth_user_id, role_code, employee_code, full_name, pin_hash, is_active)
SELECT (SELECT id FROM bpv WHERE k='mgr'), id, 'MANAGER', 'BPV-' || left(id::text, 8), 'BPV manager', hash_pin('112233'), true
FROM bpv WHERE k='mgr_auth';

-- Règlement de 150 000 : facture 1 soldée, facture 2 partielle.
UPDATE bpv SET r = record_b2b_payment_v8((SELECT id FROM bpv WHERE k='cust'), 150000, 'transfer', 'TRF-BPV',
  now(), NULL, gen_random_uuid(), ARRAY[(SELECT id FROM bpv WHERE k='cust_inv1'), (SELECT id FROM bpv WHERE k='cust_inv2')])
 WHERE k = 'cust';
CREATE FUNCTION pg_temp.pid(p_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT (r->>'payment_id')::uuid FROM bpv WHERE k=p_k $$;

SELECT ok(NOT has_function_privilege('anon', 'public.void_b2b_payment_v1(uuid,text,text,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.void_b2b_payment_v1(uuid,text,text,uuid)', 'EXECUTE'),
  'void_b2b_payment_v1: authenticated only');
SELECT ok(EXISTS (SELECT 1 FROM role_permissions WHERE role_code='SUPER_ADMIN' AND permission_code='b2b.payment.void' AND is_granted)
  AND NOT EXISTS (SELECT 1 FROM role_permissions WHERE role_code<>'SUPER_ADMIN' AND permission_code='b2b.payment.void'),
  'b2b.payment.void is granted to SUPER_ADMIN only');

-- Refus amont.
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM bpv WHERE k='mgr_auth'), true);
SELECT throws_ok(format($$SELECT void_b2b_payment_v1(%L, 'Customer transfer bounced', '112233', gen_random_uuid())$$, pg_temp.pid('cust')),
  'P0003', 'permission_denied: b2b.payment.void', 'a manager cannot void a payment');
SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
SELECT throws_ok(format($$SELECT void_b2b_payment_v1(%L, 'too short', '112233', gen_random_uuid())$$, pg_temp.pid('cust')),
  'P0001', 'reason_required', 'reason needs at least 10 characters');
SELECT throws_ok(format($$SELECT void_b2b_payment_v1(%L, 'Customer transfer bounced', NULL, gen_random_uuid())$$, pg_temp.pid('cust')),
  'P0001', 'pin_required', 'PIN is mandatory');
SELECT is(void_b2b_payment_v1(pg_temp.pid('cust'), 'Customer transfer bounced', '999999', gen_random_uuid())->>'error',
  'invalid_pin', 'a wrong PIN is returned, not raised');
SELECT ok((SELECT failed_login_attempts > 0 FROM user_profiles WHERE employee_code='EMP000'),
  'a wrong PIN feeds the lockout counter');
UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE employee_code = 'EMP000';

-- Annulation.
UPDATE bpv SET r = void_b2b_payment_v1(pg_temp.pid('cust'), 'Customer transfer bounced', '112233', id) WHERE k = 'key';
SELECT ok((SELECT (r->>'ok')::boolean FROM bpv WHERE k='key'), 'void succeeds with PIN and reason');
SELECT is((SELECT b2b_current_balance FROM customers WHERE id=(SELECT id FROM bpv WHERE k='cust')), 200000::numeric,
  'customer balance is restored');
SELECT is((SELECT count(*) FROM b2b_payment_allocations WHERE payment_id=pg_temp.pid('cust')), 0::bigint,
  'allocations of the voided payment are released');
SELECT is((SELECT status::text || '/' || coalesce(paid_at::text, 'null') FROM orders WHERE id=(SELECT id FROM bpv WHERE k='cust_inv1')),
  'b2b_pending/null', 'the settled invoice is reopened');
SELECT is((SELECT r->'reopened_invoice_ids' FROM bpv WHERE k='key'), jsonb_build_array((SELECT id FROM bpv WHERE k='cust_inv1')),
  'only the invoice that was settled is reported as reopened');
SELECT is((SELECT sum(outstanding) FROM view_b2b_invoices WHERE customer_id=(SELECT id FROM bpv WHERE k='cust')), 200000::numeric,
  'invoices are fully due again');
SELECT ok(NOT EXISTS (
  SELECT account_id, sum(debit) d, sum(credit) c FROM journal_entry_lines
   WHERE journal_entry_id = (SELECT journal_entry_id FROM b2b_payments WHERE id=pg_temp.pid('cust')) GROUP BY 1
  EXCEPT
  SELECT account_id, sum(credit), sum(debit) FROM journal_entry_lines
   WHERE journal_entry_id = (SELECT (r->>'void_je_id')::uuid FROM bpv WHERE k='key') GROUP BY 1),
  'the void entry mirrors every line of the payment entry');
SELECT is((SELECT reference_type || '/' || (reference_id = pg_temp.pid('cust'))::text FROM journal_entries
  WHERE id=(SELECT (r->>'void_je_id')::uuid FROM bpv WHERE k='key')), 'b2b_payment_void/true',
  'the void entry references the payment');
SELECT is((SELECT (metadata->>'reversed_by')::uuid FROM journal_entries
  WHERE id=(SELECT journal_entry_id FROM b2b_payments WHERE id=pg_temp.pid('cust'))),
  (SELECT (r->>'void_je_id')::uuid FROM bpv WHERE k='key'), 'the payment entry points to its reversal');
SELECT ok((SELECT voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason='Customer transfer bounced'
  AND void_journal_entry_id=(SELECT (r->>'void_je_id')::uuid FROM bpv WHERE k='key')
  FROM b2b_payments WHERE id=pg_temp.pid('cust')), 'void columns are filled');
SELECT is((SELECT count(*) FROM audit_logs WHERE action='b2b.payment.voided' AND entity_id=pg_temp.pid('cust')), 1::bigint,
  'the void is audited');
SELECT ok((SELECT NOT has_drift FROM reconcile_b2b_balance_v1((SELECT id FROM bpv WHERE k='cust'))),
  'balance cache and open invoices agree after the void');

-- Rejeu et refus.
SELECT ok((void_b2b_payment_v1(pg_temp.pid('cust'), 'Customer transfer bounced', '112233', (SELECT id FROM bpv WHERE k='key'))->>'idempotent_replay')::boolean,
  'same key replays the void');
SELECT throws_ok(format($$SELECT void_b2b_payment_v1(%L, 'Customer transfer bounced', '112233', gen_random_uuid())$$, pg_temp.pid('cust')),
  'P0001', 'payment_already_voided', 'a voided payment cannot be voided again');
SELECT throws_ok(format($$UPDATE b2b_payments SET notes = 'edit' WHERE id = %L$$, pg_temp.pid('cust')),
  'P0003', 'voided_payment_immutable', 'a voided payment is immutable');

-- Règlement par avoir : l'avoir est rendu.
WITH a AS (INSERT INTO discount_authorizations(manager_profile_id, scope)
  SELECT id, 'store_credit_grant' FROM user_profiles WHERE employee_code='EMP000' RETURNING id)
INSERT INTO bpv(k, id) SELECT 'nonce', id FROM a;
SELECT grant_store_credit_v1((SELECT id FROM bpv WHERE k='credit'), 100000, 'BPV credit funding',
  (SELECT id FROM bpv WHERE k='nonce'), gen_random_uuid());
UPDATE bpv SET r = record_b2b_payment_v8((SELECT id FROM bpv WHERE k='credit'), 60000, 'store_credit', NULL)
 WHERE k = 'credit';
SELECT is((void_b2b_payment_v1(pg_temp.pid('credit'), 'Wrong customer selected', '112233', gen_random_uuid())->>'store_credit_balance_after')::numeric,
  100000::numeric, 'voiding a store-credit payment gives the credit back');

-- Rapprochement bancaire : refus tant que la ligne est rapprochée.
UPDATE bpv SET r = record_b2b_payment_v8((SELECT id FROM bpv WHERE k='rec'), 40000, 'transfer', 'TRF-REC')
 WHERE k = 'rec';
WITH rec AS (
  INSERT INTO bank_reconciliations(account_id, period_start, period_end, currency, created_by)
  SELECT l.account_id, current_date - 400, current_date - 380, 'IDR', b.created_by
    FROM b2b_payments b JOIN journal_entry_lines l ON l.journal_entry_id=b.journal_entry_id AND l.debit > 0
   WHERE b.id = pg_temp.pid('rec') RETURNING id, created_by),
m AS (
  INSERT INTO bank_reconciliation_matches(reconciliation_id, bank_line_ids, gl_line_ids, amount, created_by)
  SELECT rec.id, ARRAY[]::uuid[], ARRAY[l.id], 0, rec.created_by
    FROM rec, b2b_payments b JOIN journal_entry_lines l ON l.journal_entry_id=b.journal_entry_id AND l.debit > 0
   WHERE b.id = pg_temp.pid('rec') RETURNING id, gl_line_ids)
INSERT INTO bank_reconciliation_gl_claims(gl_line_id, match_id) SELECT gl_line_ids[1], id FROM m;
SELECT throws_ok(format($$SELECT void_b2b_payment_v1(%L, 'Customer transfer bounced', '112233', gen_random_uuid())$$, pg_temp.pid('rec')),
  'P0001', 'payment_reconciled_unmatch_first', 'a reconciled payment must be unmatched first');
SELECT is((SELECT reconciled::text || '/' || match_kind || '/' || voided::text
  FROM get_b2b_payment_reconciliation_v1(ARRAY[pg_temp.pid('rec')])), 'true/match/false',
  'reconciliation status reports the bank match');
SELECT is((SELECT reconciled::text || '/' || voided::text
  FROM get_b2b_payment_reconciliation_v1(ARRAY[pg_temp.pid('cust')])), 'false/true',
  'reconciliation status reports a voided, unmatched payment');

SET CONSTRAINTS ALL IMMEDIATE;
SELECT throws_ok(format($$INSERT INTO b2b_payment_allocations(payment_id, invoice_id, amount_applied) VALUES (%L, %L, 1)$$,
  pg_temp.pid('cust'), (SELECT id FROM bpv WHERE k='cust_inv2')),
  'P0011', NULL, 'a voided payment can never be allocated again');

SELECT * FROM finish();
ROLLBACK;
