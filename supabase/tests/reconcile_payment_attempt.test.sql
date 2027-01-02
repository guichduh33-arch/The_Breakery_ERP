-- Sortie contrôlée d'un encaissement au résultat inconnu : nonce manager à usage
-- unique, état réel rendu, aucune vente modifiée. Tout est annulé par ROLLBACK.
BEGIN;
\ir helpers/pin_session.sql
SELECT plan(20);

CREATE FUNCTION pg_temp.mint(p_manager uuid, p_scope text DEFAULT 'payment_recovery',
  p_ttl interval DEFAULT '60 seconds') RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.discount_authorizations(manager_profile_id, scope, expires_at)
  VALUES (p_manager, p_scope, now() + p_ttl) RETURNING id $$;
CREATE FUNCTION pg_temp.check_attempt(p_key uuid, p_client uuid, p_order uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.reconcile_payment_attempt_v1(pg_temp.mint(current_setting('rp.profile')::uuid), p_key, p_client, p_order) $$;

DO $$
DECLARE v_auth uuid; v_profile uuid; v_open uuid; v_paid uuid; v_void uuid; v_session uuid;
        v_weak_auth uuid := gen_random_uuid(); v_weak uuid := gen_random_uuid();
BEGIN
  SELECT auth_user_id, id INTO STRICT v_auth, v_profile FROM public.user_profiles
   WHERE deleted_at IS NULL AND is_active AND role_code = 'SUPER_ADMIN' ORDER BY employee_code LIMIT 1;
  INSERT INTO auth.users(id, email) VALUES (v_weak_auth, v_weak_auth || '@payment-recovery.invalid');
  INSERT INTO public.user_profiles(id, auth_user_id, employee_code, full_name, pin_hash, role_code, is_active)
  VALUES (v_weak, v_weak_auth, 'RPW-' || v_weak, 'Cashier fixture', 'invalid-test-hash', 'CASHIER', true);
  PERFORM pg_temp.authenticate_pin(v_auth);

  INSERT INTO public.pos_sessions(opened_by, opening_cash) VALUES (v_weak, 0) RETURNING id INTO v_session;
  INSERT INTO public.orders(order_number, order_type, status, subtotal, tax_amount, total, session_id, served_by)
  VALUES ('RP-OPEN-' || gen_random_uuid(), 'take_out', 'pending_payment', 10000, 0, 10000, v_session, v_profile) RETURNING id INTO v_open;
  INSERT INTO public.orders(order_number, order_type, status, subtotal, tax_amount, total, session_id, served_by, idempotency_key)
  VALUES ('RP-PAID-' || gen_random_uuid(), 'take_out', 'pending_payment', 10000, 0, 10000, v_session, v_profile, gen_random_uuid()) RETURNING id INTO v_paid;
  INSERT INTO public.orders(order_number, order_type, status, subtotal, tax_amount, total, session_id, served_by,
    voided_at, voided_by, void_reason)
  VALUES ('RP-VOID-' || gen_random_uuid(), 'take_out', 'voided', 10000, 0, 10000, v_session, v_profile,
    now(), v_profile, 'Recovery fixture') RETURNING id INTO v_void;
  INSERT INTO public.counter_fire_idempotency_keys(client_uuid, order_id)
  VALUES ('00000000-0000-4000-8000-0000000000f1', v_open);

  PERFORM set_config('rp.profile', v_profile::text, true);
  PERFORM set_config('rp.weak', v_weak::text, true);
  PERFORM set_config('rp.open', v_open::text, true);
  PERFORM set_config('rp.paid', v_paid::text, true);
  PERFORM set_config('rp.void', v_void::text, true);
  PERFORM set_config('rp.nonce', pg_temp.mint(v_profile)::text, true);
END $$;

SELECT ok(NOT has_function_privilege('anon', 'public.reconcile_payment_attempt_v1(uuid,uuid,uuid,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('public', 'public.reconcile_payment_attempt_v1(uuid,uuid,uuid,uuid)', 'EXECUTE')
  AND has_function_privilege('authenticated', 'public.reconcile_payment_attempt_v1(uuid,uuid,uuid,uuid)', 'EXECUTE'),
  'closed to anon/PUBLIC, open to authenticated');

SELECT throws_ok($q$ SELECT public.reconcile_payment_attempt_v1(NULL) $q$, 'P0003', NULL, 'an authorization is required');
SELECT throws_ok($q$ SELECT public.reconcile_payment_attempt_v1(pg_temp.mint(current_setting('rp.profile')::uuid, 'discount')) $q$,
  'P0003', NULL, 'a discount authorization is refused');
SELECT throws_ok($q$ SELECT public.reconcile_payment_attempt_v1(pg_temp.mint(current_setting('rp.profile')::uuid, 'payment_recovery', '-1 second')) $q$,
  'P0003', NULL, 'an expired authorization is refused');
SELECT throws_ok($q$ SELECT public.reconcile_payment_attempt_v1(pg_temp.mint(current_setting('rp.weak')::uuid)) $q$,
  'P0003', NULL, 'an authorizer without pos.sale.void is refused');

SELECT is(public.reconcile_payment_attempt_v1(current_setting('rp.nonce')::uuid, gen_random_uuid()),
  '{"status": "not_recorded"}'::jsonb, 'an unknown key is not recorded');
SELECT throws_ok($q$ SELECT public.reconcile_payment_attempt_v1(current_setting('rp.nonce')::uuid, gen_random_uuid()) $q$,
  'P0003', NULL, 'the authorization is single use');

SELECT is(pg_temp.check_attempt((SELECT idempotency_key FROM public.orders WHERE id = current_setting('rp.paid')::uuid), NULL, NULL)
  ->> 'status', 'recorded', 'the payment key identifies the recorded sale');
SELECT is(pg_temp.check_attempt(gen_random_uuid(), NULL, current_setting('rp.void')::uuid) ->> 'status',
  'order_voided', 'a voided order is reported');

SELECT set_config('rp.result', pg_temp.check_attempt(gen_random_uuid(), '00000000-0000-4000-8000-0000000000f1', NULL)::text, true);
SELECT is(current_setting('rp.result')::jsonb ->> 'status', 'not_recorded', 'an unpaid sent order is not recorded as paid');
SELECT is(current_setting('rp.result')::jsonb #>> '{order_snapshot,order_id}', current_setting('rp.open'),
  'the open order is returned so the till can link to it');

INSERT INTO public.order_payments(order_id, method, amount) VALUES (current_setting('rp.open')::uuid, 'cash', 10000);
SELECT is(pg_temp.check_attempt(gen_random_uuid(), NULL, current_setting('rp.open')::uuid) ->> 'status',
  'settled_otherwise', 'a payment under another key is reported');
SELECT is((SELECT count(*)::int FROM public.audit_logs WHERE action = 'payment.attempt_reconciled'
  AND metadata ->> 'authorized_by' = current_setting('rp.profile') AND created_at = now()), 5, 'every check is audited');
SELECT is((SELECT status::text FROM public.orders WHERE id = current_setting('rp.open')::uuid), 'pending_payment',
  'the check never changes the order');

-- Ardoise : un acompte ne prouve pas que ce règlement-ci a été reçu.
UPDATE public.orders SET outstanding_at = now() WHERE id = current_setting('rp.paid')::uuid;
INSERT INTO public.order_payments(order_id, method, amount) VALUES (current_setting('rp.paid')::uuid, 'cash', 4000);
SELECT is(pg_temp.check_attempt(gen_random_uuid(), NULL, current_setting('rp.paid')::uuid) ->> 'status',
  'not_recorded', 'an outstanding order with a balance is not reported as settled');
INSERT INTO public.order_payments(order_id, method, amount) VALUES (current_setting('rp.paid')::uuid, 'cash', 6000);
SELECT is(pg_temp.check_attempt(gen_random_uuid(), NULL, current_setting('rp.paid')::uuid) ->> 'status',
  'settled_otherwise', 'an outstanding order paid in full is reported as settled');

-- Un envoi tardif de la tentative libérée ne peut plus rien écrire.
SELECT set_config('rp.late', gen_random_uuid()::text, true), set_config('rp.late_client', gen_random_uuid()::text, true);
SELECT is(pg_temp.check_attempt(current_setting('rp.late')::uuid, current_setting('rp.late_client')::uuid, NULL) ->> 'status',
  'not_recorded', 'a lost attempt is released');
SELECT throws_ok($q$ INSERT INTO public.orders(order_number, order_type, status, subtotal, tax_amount, total, session_id, served_by, idempotency_key)
  SELECT 'RP-LATE', 'take_out', 'pending_payment', 1, 0, 1, session_id, served_by, current_setting('rp.late')::uuid
    FROM public.orders WHERE id = current_setting('rp.open')::uuid $q$, '22023', 'payment_attempt_released', 'a late direct sale is refused');
SELECT throws_ok($q$ INSERT INTO public.pos_payment_attempt_keys(key, order_id, actor_id, request, result)
  VALUES (current_setting('rp.late')::uuid, current_setting('rp.open')::uuid, current_setting('rp.profile')::uuid, '{}', '{}') $q$,
  '22023', 'payment_attempt_released', 'a late payment of an order is refused');
SELECT throws_ok($q$ INSERT INTO public.counter_fire_idempotency_keys(client_uuid, order_id)
  VALUES (current_setting('rp.late_client')::uuid, current_setting('rp.open')::uuid) $q$,
  '22023', 'payment_attempt_released', 'a late order send is refused');

SELECT * FROM finish();
ROLLBACK;
