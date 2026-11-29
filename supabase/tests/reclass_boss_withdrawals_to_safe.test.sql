-- reclass_boss_withdrawals_to_safe_v1 — pgTAP suite (2026-11-30).
-- Run via MCP execute_sql against ikcyvlovptebroadgtvd, wrapped in BEGIN…ROLLBACK.
-- Les retraits sont créés dans la transaction par record_cash_wallet_movement_v3,
-- gate stubbée à TRUE ; ROLLBACK restaure la vraie fonction.

BEGIN;
\ir helpers/pin_session.sql
SELECT pg_temp.authenticate_pin('00000000-0000-0000-0000-000000000001');

CREATE OR REPLACE FUNCTION public.has_permission(p_uid uuid, p_perm text)
RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;

SELECT plan(14);

DO $$
BEGIN
  PERFORM set_config('rc.boss', record_cash_wallet_movement_v3('boss_withdrawal', 120000, CURRENT_DATE,
    'boss', 'd0000001-0000-0000-0000-000000000001', NULL)::text, true);
  PERFORM set_config('rc.petty', record_cash_wallet_movement_v3('undepo_to_petty', 40000, CURRENT_DATE,
    'petty', 'd0000002-0000-0000-0000-000000000002', NULL)::text, true);
  PERFORM set_config('rc.actor', (SELECT id FROM user_profiles WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1)::text, true);
END $$;

-- 1. Simulation : rien n'est écrit.
SELECT is(
  (reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid], true, NULL))->>'total',
  '120000.00', 'dry run returns the total');
SELECT is(
  (SELECT count(*)::int FROM journal_entries WHERE reference_id = current_setting('rc.boss')::uuid
     AND metadata->>'movement_type' = 'boss_withdrawal_safe_reclass'),
  0, 'dry run writes nothing');

-- 2. Refus.
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid], NULL, NULL) $q$,
  'P0001', NULL, 'NULL dry-run flag refused');
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid], false, NULL) $q$,
  'P0001', NULL, 'real run without actor refused');
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.petty')::uuid], true, NULL) $q$,
  'P0001', NULL, 'an entry that is not a boss withdrawal is refused');
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid, current_setting('rc.boss')::uuid], true, NULL) $q$,
  'P0001', NULL, 'duplicate ids refused');
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid, current_setting('rc.petty')::uuid], false, current_setting('rc.actor')::uuid) $q$,
  'P0001', NULL, 'one bad entry blocks the whole batch');
SELECT is(
  (SELECT count(*)::int FROM journal_entries WHERE reference_id = current_setting('rc.boss')::uuid
     AND metadata->>'movement_type' = 'boss_withdrawal_safe_reclass'),
  0, 'refused batch writes nothing');

-- 3. Passage réel.
DO $$
BEGIN
  PERFORM reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid], false,
                                              current_setting('rc.actor')::uuid);
  PERFORM set_config('rc.new', (SELECT id FROM journal_entries
    WHERE reference_id = current_setting('rc.boss')::uuid
      AND metadata->>'movement_type' = 'boss_withdrawal_safe_reclass')::text, true);
END $$;

SELECT is(
  (SELECT jel.debit FROM journal_entry_lines jel JOIN accounts a ON a.id = jel.account_id
    WHERE jel.journal_entry_id = current_setting('rc.new')::uuid AND a.code = '11101'),
  120000::numeric, 'reclass debits the Safe 11101');
SELECT is(
  (SELECT jel.credit FROM journal_entry_lines jel JOIN accounts a ON a.id = jel.account_id
    WHERE jel.journal_entry_id = current_setting('rc.new')::uuid AND a.code = '3110'),
  120000::numeric, 'reclass credits Owner Drawing 3110');
SELECT is(
  (SELECT sum(jel.debit - jel.credit) FROM journal_entry_lines jel JOIN accounts a ON a.id = jel.account_id
    WHERE a.code = '3110' AND jel.journal_entry_id IN (current_setting('rc.boss')::uuid, current_setting('rc.new')::uuid)),
  0::numeric, '3110 nets to zero for the withdrawal and its reclass');
SELECT is(
  (SELECT entry_date FROM journal_entries WHERE id = current_setting('rc.new')::uuid),
  (SELECT entry_date FROM journal_entries WHERE id = current_setting('rc.boss')::uuid),
  'reclass keeps the date of the withdrawal');

-- 4. Rejeu refusé, droits.
SELECT throws_ok(
  $q$ SELECT reclass_boss_withdrawals_to_safe_v1(ARRAY[current_setting('rc.boss')::uuid], true, NULL) $q$,
  'P0003', NULL, 'an entry already reclassed is refused');
SELECT ok(
  NOT has_function_privilege('authenticated', 'reclass_boss_withdrawals_to_safe_v1(uuid[],boolean,uuid)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'reclass_boss_withdrawals_to_safe_v1(uuid[],boolean,uuid)', 'EXECUTE'),
  'only service_role may execute the reclass');

SELECT * FROM finish();
ROLLBACK;
