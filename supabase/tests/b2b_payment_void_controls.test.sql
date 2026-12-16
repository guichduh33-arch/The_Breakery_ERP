-- Contrôles d'annulation d'un règlement B2B ajoutés par la revue du 2026-12-16 :
--   I1 : un règlement annulé et sa contre-passation sortent du GL bancaire effectif ;
--   I2 : une annulation d'espèces est refusée dès qu'une sortie du coffre est passée ;
--   I3 : rapprochement par clearing, net_fee, transit et période finalisée ;
--        get_b2b_payment_reconciliation_v1 (kinds, tableau vide, borne, authentification) ;
--   I4 : justificatif PNG, contrôle d'existence du justificatif après les règles métier ;
--   M1 : le rejeu d'un règlement annulé le signale (voided = true) ;
--   M3 : un motif d'annulation sans lettre est refusé (RPC et contrainte).
-- Auth simulée via request.jwt.claim.sub (EMP000, SUPER_ADMIN). Fixtures propres, sans
-- écriture dans auth.users ni business_config. Exécuté sous BEGIN/ROLLBACK.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(22);

SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);
UPDATE user_profiles SET pin_hash = hash_pin('112233'), locked_until = NULL, failed_login_attempts = 0
 WHERE employee_code = 'EMP000';

CREATE TEMP TABLE bvc(k text PRIMARY KEY, id uuid, r jsonb);
INSERT INTO bvc(k, id) VALUES ('cat', gen_random_uuid()), ('product', gen_random_uuid()),
  ('cust', gen_random_uuid()), ('keyA', gen_random_uuid()), ('proof', gen_random_uuid()),
  ('me', (SELECT id FROM user_profiles WHERE employee_code='EMP000'));
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BVC category', 'bvc-' || id::text, 'retail' FROM bvc WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BVC-' || left(id::text, 8), 'BVC product',
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM bvc WHERE k='product';
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BVC customer', 'b2b', (SELECT id FROM bvc WHERE k='cat'), NULL FROM bvc WHERE k='cust';
-- Une facture de 1 000 000 couvre tous les règlements du test.
SELECT create_b2b_order_v12((SELECT id FROM bvc WHERE k='cust'), jsonb_build_array(jsonb_build_object('product_id',
  (SELECT id FROM bvc WHERE k='product'), 'quantity', 10)), NULL, NULL, gen_random_uuid());

CREATE FUNCTION pg_temp.pay(p_method payment_method, p_reference text, p_key uuid DEFAULT gen_random_uuid(),
  p_amount numeric DEFAULT 10000, p_proof text DEFAULT NULL) RETURNS jsonb LANGUAGE sql AS $$
  SELECT record_b2b_payment_v8((SELECT id FROM bvc WHERE k='cust'), p_amount, p_method, p_reference,
    now(), NULL, p_key, NULL, p_proof, false)
$$;
CREATE FUNCTION pg_temp.pid(p_k text) RETURNS uuid LANGUAGE sql AS $$ SELECT (r->>'payment_id')::uuid FROM bvc WHERE k=p_k $$;
CREATE FUNCTION pg_temp.debit_line(p_k text) RETURNS uuid LANGUAGE sql AS $$
  SELECT l.id FROM b2b_payments b JOIN journal_entry_lines l ON l.journal_entry_id = b.journal_entry_id AND l.debit > 0
   WHERE b.id = pg_temp.pid(p_k) $$;
CREATE FUNCTION pg_temp.void_sql(p_k text, p_reason text DEFAULT 'Customer transfer bounced') RETURNS text LANGUAGE sql AS $$
  SELECT format($q$SELECT void_b2b_payment_v1(%L, %L, '112233', gen_random_uuid())$q$, pg_temp.pid(p_k), p_reason) $$;

INSERT INTO bvc(k, r) VALUES
  ('A', pg_temp.pay('cash', NULL, (SELECT id FROM bvc WHERE k='keyA'))),
  ('B', pg_temp.pay('cash', NULL)),
  ('T', pg_temp.pay('transfer', 'BVC-T')),
  ('N', pg_temp.pay('transfer', 'BVC-N')),
  ('X', pg_temp.pay('transfer', 'BVC-X')),
  ('F', pg_temp.pay('transfer', 'BVC-F')),
  ('H1', pg_temp.pay('transfer', 'BVC-H1')),
  ('H2', pg_temp.pay('transfer', 'BVC-H2'));

-- I2 : espèces sans sortie du coffre → annulation possible.
SELECT ok((SELECT l.account_id = resolve_mapping_account('CASH_WALLET_UNDEPOSITED') FROM journal_entry_lines l
            WHERE l.id = pg_temp.debit_line('A')), 'a cash payment debits the undeposited cash wallet');
UPDATE bvc SET r = r || jsonb_build_object('void', void_b2b_payment_v1(pg_temp.pid('A'), 'Cash counted twice by mistake', '112233', gen_random_uuid()))
 WHERE k = 'A';
SELECT ok((SELECT (r->'void'->>'ok')::boolean FROM bvc WHERE k='A'), 'cash still in the wallet: the void succeeds');

-- I1 : le règlement annulé et sa contre-passation sortent du GL bancaire effectif.
SELECT ok(NOT (SELECT _bank_gl_effective(j.status, j.reference_type, j.reference_id) FROM journal_entries j
                WHERE j.id = (SELECT journal_entry_id FROM b2b_payments WHERE id = pg_temp.pid('A'))),
  'the entry of a voided payment is not an effective bank GL line');
SELECT ok(NOT (SELECT _bank_gl_effective(j.status, j.reference_type, j.reference_id) FROM journal_entries j
                WHERE j.id = (SELECT void_journal_entry_id FROM b2b_payments WHERE id = pg_temp.pid('A'))),
  'the void entry of that payment is not an effective bank GL line either');
SELECT ok((SELECT _bank_gl_effective(j.status, j.reference_type, j.reference_id) FROM journal_entries j
            WHERE j.id = (SELECT journal_entry_id FROM b2b_payments WHERE id = pg_temp.pid('T'))),
  'the entry of an active payment stays an effective bank GL line');

-- M1 : le rejeu avec la même clé signale l'annulation.
SELECT is((SELECT r2->>'idempotent_replay' || '/' || (r2->>'voided') FROM
            (SELECT pg_temp.pay('cash', NULL, (SELECT id FROM bvc WHERE k='keyA')) AS r2) s),
  'true/true', 'replaying a voided payment reports it as voided');

-- I2 : une sortie du coffre après le règlement bloque l'annulation.
SELECT ok((record_cash_wallet_movement_v4('bank_deposit', 10000, current_date, 'BVC deposit', gen_random_uuid())->>'je_id') IS NOT NULL,
  'the cash is deposited at the bank');
SELECT throws_ok(pg_temp.void_sql('B'), 'P0001', 'cash_already_deposited',
  'a cash payment cannot be voided once cash left the wallet');
SELECT is((SELECT voided_at FROM b2b_payments WHERE id = pg_temp.pid('B')), NULL::timestamptz,
  'the refused void leaves the payment active');

-- M3 : un motif doit contenir au moins une lettre.
SELECT throws_ok(pg_temp.void_sql('T', '1234567890'), 'P0001', 'reason_required', 'a reason made of digits only is refused');
SELECT throws_ok(format($$UPDATE b2b_payments SET voided_at = now(), voided_by = %L, void_reason = '1234567890',
  void_journal_entry_id = %L WHERE id = %L$$, (SELECT id FROM bvc WHERE k='me'),
  (SELECT void_journal_entry_id FROM b2b_payments WHERE id = pg_temp.pid('A')), pg_temp.pid('T')),
  '23514', NULL, 'the table refuses a void reason without a letter');

-- I3 : rapprochement par clearing, net_fee et transit.
WITH rec AS (
  INSERT INTO bank_reconciliations(account_id, period_start, period_end, currency, created_by)
  SELECT l.account_id, current_date - 400, current_date - 380, 'IDR', (SELECT id FROM bvc WHERE k='me')
    FROM journal_entry_lines l WHERE l.id = pg_temp.debit_line('T') RETURNING id)
INSERT INTO bvc(k, id) SELECT 'rec', id FROM rec;
INSERT INTO bank_reconciliation_entries(id, reconciliation_id, kind, bank_line_ids, clearing_line_ids,
  journal_entry_id, bank_gl_line_id, fee_amount, created_by)
SELECT gen_random_uuid(), (SELECT id FROM bvc WHERE k='rec'), v.kind, ARRAY[]::uuid[], ARRAY[pg_temp.debit_line(v.src)],
  (SELECT journal_entry_id FROM b2b_payments WHERE id = pg_temp.pid(v.helper)), pg_temp.debit_line(v.helper),
  0, (SELECT id FROM bvc WHERE k='me')
  FROM (VALUES ('settlement', 'T', 'H1'), ('net_fee', 'N', 'H2')) v(kind, src, helper);
INSERT INTO bank_reconciliation_clearing_claims(gl_line_id, bank_entry_id)
SELECT pg_temp.debit_line('T'), e.id FROM bank_reconciliation_entries e WHERE e.bank_gl_line_id = pg_temp.debit_line('H1');
INSERT INTO bank_reconciliation_net_fee_claims(gl_line_id, bank_entry_id)
SELECT pg_temp.debit_line('N'), e.id FROM bank_reconciliation_entries e WHERE e.bank_gl_line_id = pg_temp.debit_line('H2');
INSERT INTO bank_reconciliation_transit(reconciliation_id, gl_line_id, reason)
SELECT (SELECT id FROM bvc WHERE k='rec'), pg_temp.debit_line('X'), 'Deposit not yet on the statement';

SELECT throws_ok(pg_temp.void_sql('T'), 'P0001', 'payment_reconciled_unmatch_first',
  'a payment cleared by a bank entry must be unmatched first');
SELECT throws_ok(pg_temp.void_sql('N'), 'P0001', 'payment_reconciled_unmatch_first',
  'a payment claimed by a net fee entry must be unmatched first');
SELECT throws_ok(pg_temp.void_sql('X'), 'P0001', 'payment_in_bank_transit_unmark_first',
  'a payment marked in transit must be unmarked first');
SELECT is((SELECT string_agg(payment_number || ':' || reconciled || '/' || coalesce(match_kind, '-') || '/'
                             || in_transit || '/' || coalesce(reconciliation_status, '-'), ' ' ORDER BY payment_number)
             FROM get_b2b_payment_reconciliation_v1(ARRAY[pg_temp.pid('T'), pg_temp.pid('N'), pg_temp.pid('X')])),
  (SELECT string_agg(p.payment_number || ':' || CASE p.id WHEN pg_temp.pid('T') THEN 'true/clearing/false/draft'
                                                          WHEN pg_temp.pid('N') THEN 'true/net_fee/false/draft'
                                                          ELSE 'false/-/true/-' END, ' ' ORDER BY p.payment_number)
     FROM b2b_payments p WHERE p.id IN (pg_temp.pid('T'), pg_temp.pid('N'), pg_temp.pid('X'))),
  'reconciliation status reports clearing, net fee and transit');
SELECT is((SELECT count(*) FROM get_b2b_payment_reconciliation_v1(ARRAY[]::uuid[])), 0::bigint,
  'an empty id list returns no row');
SELECT throws_ok($$SELECT * FROM get_b2b_payment_reconciliation_v1(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 501)))$$,
  'P0001', 'too_many_payment_ids', 'more than 500 ids are refused');
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT throws_ok($$SELECT * FROM get_b2b_payment_reconciliation_v1(ARRAY[gen_random_uuid()])$$,
  'P0001', 'not_authenticated', 'reconciliation status needs a signed-in user');
SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);

-- I4 : justificatif PNG, et règles métier contrôlées avant l'existence du fichier.
SELECT ok((SELECT 'image/png' = ANY (allowed_mime_types) FROM storage.buckets WHERE id='b2b-payment-proofs'),
  'the proof bucket accepts PNG');
INSERT INTO storage.objects(bucket_id, name)
SELECT 'b2b-payment-proofs', 'payments/' || (SELECT id FROM bvc WHERE k='cust') || '/' || (SELECT id FROM bvc WHERE k='proof') || '.png';
SELECT is((pg_temp.pay('transfer', 'BVC-PNG', p_proof => 'payments/' || (SELECT id FROM bvc WHERE k='cust') || '/'
            || (SELECT id FROM bvc WHERE k='proof') || '.png')->>'proof_path'),
  'payments/' || (SELECT id FROM bvc WHERE k='cust') || '/' || (SELECT id FROM bvc WHERE k='proof') || '.png',
  'a PNG proof is attached to the payment');
SELECT throws_ok(format($$SELECT pg_temp.pay('transfer', 'BVC-OVER', gen_random_uuid(), 50000000, %L)$$,
  'payments/' || (SELECT id FROM bvc WHERE k='cust') || '/' || gen_random_uuid() || '.pdf'),
  'P0011', NULL, 'an overpayment is refused before the proof is looked for, so nothing is uploaded');

-- I3 : pas de contre-passation dans une période bancaire finalisée.
INSERT INTO bank_reconciliations(account_id, period_start, period_end, currency, created_by, status,
  finalized_at, finalized_by, snapshot)
SELECT l.account_id, current_date - 5, current_date + 5, 'IDR', (SELECT id FROM bvc WHERE k='me'), 'finalized',
  now(), (SELECT id FROM bvc WHERE k='me'), '{}'::jsonb
  FROM journal_entry_lines l WHERE l.id = pg_temp.debit_line('F');
SELECT throws_ok(pg_temp.void_sql('F'), 'P0001', 'bank_period_finalized',
  'a payment cannot be voided into a finalized bank period');

SELECT * FROM finish();
ROLLBACK;
