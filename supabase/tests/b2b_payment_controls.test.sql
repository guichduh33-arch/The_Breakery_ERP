-- Règlement B2B v8 : référence, date métier, justificatif, clé d'idempotence.
-- Auth simulée via request.jwt.claim.sub (EMP000, SUPER_ADMIN). Fixtures propres,
-- annulées par le ROLLBACK final.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(24);

SELECT set_config('request.jwt.claim.sub', (SELECT auth_user_id::text FROM user_profiles WHERE employee_code='EMP000'), true);

CREATE TEMP TABLE bpc(k text PRIMARY KEY, id uuid);
INSERT INTO bpc VALUES ('cat', gen_random_uuid()), ('product', gen_random_uuid()),
  ('cust', gen_random_uuid()), ('other', gen_random_uuid()), ('key', gen_random_uuid()),
  ('proof', gen_random_uuid());
INSERT INTO customer_categories(id, name, slug, price_modifier_type)
SELECT id, 'BPC category', 'bpc-' || id::text, 'retail' FROM bpc WHERE k='cat';
INSERT INTO products(id, sku, name, category_id, retail_price, track_inventory, deduct_stock, is_display_item)
SELECT id, 'BPC-' || left(id::text, 8), 'BPC product',
  (SELECT id FROM categories WHERE deleted_at IS NULL LIMIT 1), 100000, false, false, false
FROM bpc WHERE k='product';
INSERT INTO customers(id, name, customer_type, category_id, b2b_credit_limit)
SELECT id, 'BPC ' || k, 'b2b', (SELECT id FROM bpc WHERE k='cat'), NULL FROM bpc WHERE k IN ('cust','other');
SELECT create_b2b_order_v12(c.id, jsonb_build_array(jsonb_build_object('product_id',
  (SELECT id FROM bpc WHERE k='product'), 'quantity', 3)), NULL, NULL, gen_random_uuid())
FROM bpc c WHERE c.k IN ('cust','other');

CREATE FUNCTION pg_temp.pay(p_amount numeric, p_method payment_method, p_reference text,
  p_paid_at timestamptz DEFAULT now(), p_key uuid DEFAULT NULL, p_proof text DEFAULT NULL,
  p_confirm boolean DEFAULT false, p_who text DEFAULT 'cust') RETURNS jsonb LANGUAGE sql AS $$
  SELECT record_b2b_payment_v8((SELECT id FROM bpc WHERE k=p_who), p_amount, p_method, p_reference,
    p_paid_at, NULL, p_key, NULL, p_proof, p_confirm)
$$;

-- Contrat de version et droits.
SELECT ok(to_regprocedure('public.record_b2b_payment_v7(uuid,numeric,payment_method,text,timestamptz,text,uuid,uuid[])') IS NULL,
  'record_b2b_payment_v7 is dropped');
SELECT ok(NOT has_function_privilege('anon', 'public.record_b2b_payment_v8(uuid,numeric,payment_method,text,timestamptz,text,uuid,uuid[],text,boolean)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.record_b2b_payment_v8(uuid,numeric,payment_method,text,timestamptz,text,uuid,uuid[],text,boolean)', 'EXECUTE'),
  'v8: authenticated only, never anon');

-- Référence obligatoire hors espèces et avoir.
SELECT throws_ok($$SELECT pg_temp.pay(10000, 'transfer', NULL)$$, 'P0001', 'reference_required',
  'transfer without reference is refused');
SELECT throws_ok($$SELECT pg_temp.pay(10000, 'qris', '   ')$$, 'P0001', 'reference_required',
  'blank reference is refused');
SELECT lives_ok($$SELECT pg_temp.pay(10000, 'cash', NULL)$$, 'cash needs no reference');
SELECT is((SELECT reference FROM b2b_payments WHERE customer_id=(SELECT id FROM bpc WHERE k='cust') AND method='cash'),
  NULL, 'cash payment stores no reference');

-- Jour métier.
SELECT throws_ok($$SELECT pg_temp.pay(10000, 'transfer', 'TRF-FUT', now() + interval '2 days')$$, 'P0001',
  'paid_at_in_future', 'a payment dated after today is refused');
SELECT throws_ok($$SELECT pg_temp.pay(10000, 'transfer', 'TRF-OLD', now() - interval '35 days')$$, 'P0001',
  'paid_at_backdate_confirmation_required', 'more than 30 days back needs explicit confirmation');
SELECT lives_ok($$SELECT pg_temp.pay(10000, 'transfer', 'TRF-OLD', now() - interval '35 days', p_confirm => true)$$,
  'confirmed backdate is accepted');
SELECT lives_ok($$SELECT pg_temp.pay(10000, 'transfer', 'TRF-29', now() - interval '29 days')$$,
  '29 days back needs no confirmation');

-- Clé d'idempotence : même demande rejouée, autre demande refusée.
CREATE TEMP TABLE bpc_first AS SELECT pg_temp.pay(20000, 'transfer', ' TRF-KEY ', now(), (SELECT id FROM bpc WHERE k='key')) AS r;
SELECT is((SELECT reference FROM b2b_payments WHERE id=(SELECT (r->>'payment_id')::uuid FROM bpc_first)), 'TRF-KEY',
  'reference is stored trimmed');
SELECT ok((pg_temp.pay(20000, 'transfer', 'TRF-KEY', now(), (SELECT id FROM bpc WHERE k='key'))->>'idempotent_replay')::boolean
  AND (pg_temp.pay(20000, 'transfer', 'TRF-KEY', now(), (SELECT id FROM bpc WHERE k='key'))->>'payment_id')=(SELECT r->>'payment_id' FROM bpc_first),
  'same key + same request replays the first payment');
SELECT throws_ok(format($$SELECT pg_temp.pay(25000, 'transfer', 'TRF-KEY', now(), %L)$$, (SELECT id FROM bpc WHERE k='key')),
  'P0001', 'idempotency_key_reused', 'same key with another amount is refused');
SELECT throws_ok(format($$SELECT pg_temp.pay(20000, 'cash', NULL, now(), %L)$$, (SELECT id FROM bpc WHERE k='key')),
  'P0001', 'idempotency_key_reused', 'same key with another method is refused');
SELECT throws_ok(format($$SELECT pg_temp.pay(20000, 'transfer', 'TRF-KEY', now(), %L, p_who => 'other')$$, (SELECT id FROM bpc WHERE k='key')),
  'P0001', 'idempotency_key_reused', 'same key for another customer is refused');
SELECT is((SELECT count(*) FROM b2b_payments WHERE idempotency_key=(SELECT id FROM bpc WHERE k='key')), 1::bigint,
  'a reused key never creates a second payment');

-- Justificatif.
SELECT throws_ok($$SELECT pg_temp.pay(5000, 'transfer', 'TRF-P1', p_proof => 'payments/not-a-uuid/x.pdf')$$,
  'P0001', 'proof_path_invalid', 'malformed proof path is refused');
SELECT throws_ok(format($$SELECT pg_temp.pay(5000, 'transfer', 'TRF-P2', p_proof => %L)$$,
  'payments/' || (SELECT id FROM bpc WHERE k='other') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf'),
  'P0001', 'proof_path_invalid', 'a proof filed under another customer is refused');
SELECT throws_ok(format($$SELECT pg_temp.pay(5000, 'transfer', 'TRF-P3', p_proof => %L)$$,
  'payments/' || (SELECT id FROM bpc WHERE k='cust') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf'),
  'P0002', 'proof_not_found', 'a proof that was never uploaded is refused');
INSERT INTO storage.objects(bucket_id, name)
SELECT 'b2b-payment-proofs', 'payments/' || (SELECT id FROM bpc WHERE k='cust') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf';
SELECT is((pg_temp.pay(5000, 'transfer', 'TRF-P4', p_proof => 'payments/' || (SELECT id FROM bpc WHERE k='cust') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf')->>'proof_path'),
  'payments/' || (SELECT id FROM bpc WHERE k='cust') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf',
  'uploaded proof is attached to the payment');
SELECT throws_ok(format($$SELECT pg_temp.pay(5000, 'transfer', 'TRF-P5', p_proof => %L)$$,
  'payments/' || (SELECT id FROM bpc WHERE k='cust') || '/' || (SELECT id FROM bpc WHERE k='proof') || '.pdf'),
  'P0001', 'proof_already_used', 'one proof backs one payment only');
SELECT throws_ok(format($$UPDATE b2b_payments SET proof_path = NULL WHERE reference = 'TRF-P4'$$),
  'P0003', 'payment_proof_immutable', 'an attached proof cannot be detached');

-- Bucket privé et politiques.
SELECT ok((SELECT NOT public FROM storage.buckets WHERE id='b2b-payment-proofs'), 'proof bucket is private');
SELECT is((SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
  AND policyname IN ('b2b_payment_proofs_insert','b2b_payment_proofs_select','b2b_payment_proofs_no_overwrite','b2b_payment_proofs_no_delete')),
  4::bigint, 'proof bucket has insert, read, no-overwrite and no-delete policies');

SELECT * FROM finish();
ROLLBACK;
