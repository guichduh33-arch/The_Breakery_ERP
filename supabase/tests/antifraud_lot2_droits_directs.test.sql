-- Lot antifraude 2 (audit du 2026-12-05) : droits directs de la base.
-- Migration 20261205000005_antifraud_lot2_droits_directs.sql.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(12);

-- 1. Aucun profil ne naît hors de create_user.
SELECT ok(NOT has_table_privilege('authenticated', 'public.user_profiles', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.user_profiles', 'DELETE')
  AND NOT has_table_privilege('anon', 'public.user_profiles', 'INSERT'),
  'Employees cannot insert or delete a profile directly');
SELECT is((SELECT count(*) FROM pg_policies WHERE tablename = 'user_profiles' AND policyname = 'perm_create'),
  0::bigint, 'The direct profile creation policy is gone');

-- 2. Prix, suppression douce et activation d'un produit : RPC auditée seulement.
SELECT ok(NOT has_column_privilege('authenticated', 'public.products', 'retail_price', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.products', 'wholesale_price', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.products', 'deleted_at', 'UPDATE')
  AND NOT has_column_privilege('authenticated', 'public.products', 'is_active', 'UPDATE'),
  'Employees cannot change price, deletion or activation of a product directly');
SELECT ok(has_function_privilege('authenticated',
  (SELECT p.oid FROM pg_proc p WHERE p.proname ~ '^update_product_v[0-9]+$' AND p.pronamespace = 'public'::regnamespace
    ORDER BY substring(p.proname from '[0-9]+$')::int DESC LIMIT 1), 'EXECUTE'),
  'The audited product update RPC stays callable');

-- 3. Numérotation des écritures.
SELECT ok(NOT has_function_privilege('authenticated', 'public.next_journal_entry_number(date)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.next_journal_entry_number(date)', 'EXECUTE'),
  'Employees cannot burn journal entry numbers');

-- 4. Comptage à l'aveugle.
SELECT ok((SELECT qual FROM pg_policies WHERE tablename = 'inventory_count_items'
    AND policyname = 'count_items_owner_only' AND permissive = 'RESTRICTIVE')
  ~ 'is_business_owner_v1\(\).*can_view_stock_v2\(\).*finalized',
  'Expected quantities of an open count stay with the owner');

-- 5. Aucun TRUNCATE ni TRIGGER pour les rôles applicatifs ; ventes en RPC seulement.
SELECT is((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    AND (has_table_privilege('authenticated', c.oid, 'TRUNCATE') OR has_table_privilege('authenticated', c.oid, 'TRIGGER')
      OR has_table_privilege('anon', c.oid, 'TRUNCATE') OR has_table_privilege('anon', c.oid, 'TRIGGER'))),
  0::bigint, 'No public table grants TRUNCATE or TRIGGER to application roles');
SELECT ok(NOT has_table_privilege('authenticated', 'public.orders', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.orders', 'UPDATE')
  AND NOT has_table_privilege('authenticated', 'public.orders', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.order_items', 'INSERT')
  AND NOT has_table_privilege('authenticated', 'public.order_items', 'DELETE')
  AND NOT has_table_privilege('authenticated', 'public.journal_entry_sequences', 'UPDATE'),
  'Orders, order lines and entry sequences have no direct write grant');

-- 6. Verrouillage PIN des RPC : politique configurable, v1 retirée.
SELECT hasnt_function('public', 'record_pin_failure_v1', ARRAY['uuid', 'text'], 'record_pin_failure_v1 is dropped');
SELECT ok(NOT has_function_privilege('authenticated', 'public.record_pin_failure_v2(uuid, text)', 'EXECUTE'),
  'record_pin_failure_v2 is internal');
SELECT ok(pg_get_functiondef('public._verify_pin_with_lockout(uuid, text)'::regprocedure) ~ 'record_pin_failure_v2',
  'The RPC PIN helper uses the configurable policy');

DO $t$
DECLARE v_prof uuid; i int; v_r jsonb;
BEGIN
  SELECT id INTO v_prof FROM user_profiles WHERE deleted_at IS NULL AND role_code <> 'SUPER_ADMIN' LIMIT 1;
  UPDATE business_config SET pin_max_failed = 4, pin_lockout_minutes = 30 WHERE id = 1;
  UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = v_prof;
  FOR i IN 1..4 LOOP v_r := record_pin_failure_v2(v_prof, 'rpc'); END LOOP;
  PERFORM set_config('lot2.lock_ok', ((v_r->>'locked')::boolean AND (SELECT locked_until BETWEEN now() + interval '29 minutes'
    AND now() + interval '31 minutes' FROM user_profiles WHERE id = v_prof))::text, true);
END
$t$;
SELECT is(current_setting('lot2.lock_ok'), 'true', 'A configured 4 failures / 30 minutes policy locks the RPC path');

SELECT * FROM finish();
ROLLBACK;
