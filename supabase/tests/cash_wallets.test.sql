-- Cash Wallets / Trésorerie — pgTAP suite.
-- Run via MCP execute_sql against ikcyvlovptebroadgtvd, wrapped in BEGIN…ROLLBACK.
-- NOTE: write-path cases stub public.has_permission to TRUE inside the txn so the
-- SECURITY DEFINER RPC's gate passes for the test caller (auth.uid() is NULL under
-- execute_sql); ROLLBACK restores the real function.

BEGIN;
\ir helpers/pin_session.sql
SELECT pg_temp.authenticate_pin('00000000-0000-0000-0000-000000000001');

-- Stub the permission gate for write-path cases (rolled back at COMMIT/ROLLBACK).
CREATE OR REPLACE FUNCTION public.has_permission(p_uid uuid, p_perm text)
RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;

SELECT plan(44);

-- ── Task 1: COA accounts, mappings, permissions ───────────────────────────────
SELECT ok( (SELECT is_postable FROM accounts WHERE code='1117'), '1117 Small Money is postable');
SELECT is( (SELECT account_type FROM accounts WHERE code='1117'), 'asset', '1117 is an asset');
SELECT is( (SELECT balance_type FROM accounts WHERE code='3110'), 'debit', '3110 Owner Drawing is debit-balance');
SELECT is( (SELECT code FROM accounts WHERE id = resolve_mapping_account('CASH_WALLET_SMALL_MONEY')), '1117', 'small-money mapping → 1117');
SELECT is( (SELECT code FROM accounts WHERE id = resolve_mapping_account('OWNER_DRAWING')), '3110', 'owner-drawing mapping → 3110');
SELECT ok( EXISTS(SELECT 1 FROM permissions WHERE code='accounting.cash.write'), 'cash.write permission exists');
SELECT ok( EXISTS(SELECT 1 FROM role_permissions WHERE role_code='MANAGER' AND permission_code='accounting.cash.write'), 'MANAGER has cash.write');

-- ── Task 2: record_cash_wallet_movement_v4 ───────────────────────────────────────────
DO $$
DECLARE v_je uuid;
BEGIN
  v_je := (record_cash_wallet_movement_v4('undepo_to_petty', 100000, CURRENT_DATE, 'test transfer',
                                  '11111111-1111-1111-1111-111111111111', NULL)->>'je_id')::uuid;
  PERFORM set_config('cash.test_je', v_je::text, true);
END $$;

SELECT is(
  (SELECT debit FROM journal_entry_lines jel JOIN accounts a ON a.id=jel.account_id
   WHERE jel.journal_entry_id=current_setting('cash.test_je')::uuid AND a.code='1111'),
  100000::numeric, 'undepo_to_petty debits Petty Cash 1111');
SELECT is(
  (SELECT credit FROM journal_entry_lines jel JOIN accounts a ON a.id=jel.account_id
   WHERE jel.journal_entry_id=current_setting('cash.test_je')::uuid AND a.code='1110'),
  100000::numeric, 'undepo_to_petty credits Undeposited 1110');
SELECT is(
  (SELECT total_debit FROM journal_entries WHERE id=current_setting('cash.test_je')::uuid),
  (SELECT total_credit FROM journal_entries WHERE id=current_setting('cash.test_je')::uuid),
  'JE is balanced');
SELECT is(
  (record_cash_wallet_movement_v4('undepo_to_petty',100000,CURRENT_DATE,'test transfer',
                          '11111111-1111-1111-1111-111111111111',NULL)->>'je_id')::uuid,
  current_setting('cash.test_je')::uuid, 'replay returns the first JE id');
SELECT throws_ok(
  $q$ SELECT record_cash_wallet_movement_v4('bank_deposit',-5,CURRENT_DATE,'x',
        '22222222-2222-2222-2222-222222222222',NULL) $q$,
  'P0001', NULL, 'non-positive amount rejected');
SELECT throws_ok(
  $q$ SELECT record_cash_wallet_movement_v4('teleport',5,CURRENT_DATE,'x',
        '33333333-3333-3333-3333-333333333333',NULL) $q$,
  'P0001', NULL, 'unknown movement type rejected');
SELECT throws_ok(
  $q$ SELECT record_cash_wallet_movement_v4('adjustment_gain',5,CURRENT_DATE,'count over',
        '44444444-4444-4444-4444-444444444444',NULL) $q$,
  'P0001', NULL, 'adjustment requires p_wallet_code');
SELECT is(
  has_function_privilege('anon','record_cash_wallet_movement_v4(text,numeric,date,text,uuid,text,uuid,text)','EXECUTE'),
  false, 'anon has no EXECUTE on record_cash_wallet_movement_v4');

-- ── Task 4: read RPCs (balances + ledger) ─────────────────────────────────────
DO $$
BEGIN
  PERFORM record_cash_wallet_movement_v4('undepo_to_petty',100000,CURRENT_DATE,'replenish',
                                         'aaaa1111-1111-1111-1111-111111111111',NULL);
  PERFORM record_cash_wallet_movement_v4('bank_deposit',50000,CURRENT_DATE,'deposit',
                                         'aaaa2222-2222-2222-2222-222222222222',NULL);
END $$;

SELECT ok( EXISTS(SELECT 1 FROM get_cash_wallet_balances_v5() WHERE account_code='1110'), 'balances include 1110');
SELECT ok( EXISTS(SELECT 1 FROM get_cash_wallet_balances_v5() WHERE account_code='1117'), 'balances include 1117');
SELECT cmp_ok(
  (SELECT count(*)::int FROM get_cash_wallet_ledger_v5('1111', CURRENT_DATE-1, CURRENT_DATE+1)), '>=', 1,
  'petty ledger returns at least the transfer row');
SELECT is(
  (SELECT in_amount FROM get_cash_wallet_ledger_v5('1111', CURRENT_DATE-1, CURRENT_DATE+1)
   WHERE remark LIKE '%replenish%' LIMIT 1),
  100000::numeric, 'petty In row = 100000');
SELECT cmp_ok(
  (SELECT count(*)::int FROM get_cash_wallet_ledger_v5('1110', CURRENT_DATE-1, CURRENT_DATE+1)), '>=', 1,
  'undeposited ledger executes and returns rows');

-- ── Coffre physique 11101 (2026-11-30) ────────────────────────────────────────
SELECT is( (SELECT cash_flow_section::text FROM accounts WHERE code='11101'), 'none',
  '11101 Safe is treasury (cash_flow_section none)');
SELECT is( (SELECT account_class FROM accounts WHERE code='11101'), 1::smallint, '11101 is class 1');
SELECT is( (SELECT code FROM accounts WHERE id = resolve_mapping_account('CASH_WALLET_SAFE')), '11101',
  'safe mapping → 11101');

DO $$
BEGIN
  PERFORM set_config('cash.safe_in', record_cash_wallet_movement_v4('undepo_to_safe', 70000, CURRENT_DATE,
    'to safe', 'c0000001-0000-0000-0000-000000000001', NULL)->>'je_id', true);
  PERFORM set_config('cash.safe_bank', record_cash_wallet_movement_v4('safe_bank_deposit', 30000, CURRENT_DATE,
    'safe to bank', 'c0000002-0000-0000-0000-000000000002', NULL)->>'je_id', true);
  PERFORM set_config('cash.safe_petty', record_cash_wallet_movement_v4('safe_to_petty', 10000, CURRENT_DATE,
    'safe to petty', 'c0000003-0000-0000-0000-000000000003', NULL)->>'je_id', true);
  PERFORM set_config('cash.safe_back', record_cash_wallet_movement_v4('safe_to_undepo', 5000, CURRENT_DATE,
    'safe back', 'c0000004-0000-0000-0000-000000000004', NULL)->>'je_id', true);
  PERFORM set_config('cash.safe_adj', record_cash_wallet_movement_v4('adjustment_gain', 2000, CURRENT_DATE,
    'safe count over', 'c0000005-0000-0000-0000-000000000005', '11101')->>'je_id', true);
  PERFORM set_config('cash.safe_short', record_cash_wallet_movement_v4('adjustment_loss', 1500, CURRENT_DATE,
    'safe count short', 'c0000006-0000-0000-0000-000000000006', '11101')->>'je_id', true);
END $$;

CREATE FUNCTION pg_temp.je_line(p_je text, p_code text) RETURNS text LANGUAGE sql AS $$
  SELECT 'D' || jel.debit::bigint || ' C' || jel.credit::bigint
    FROM journal_entry_lines jel JOIN accounts a ON a.id = jel.account_id
   WHERE jel.journal_entry_id = current_setting(p_je)::uuid AND a.code = p_code $$;

SELECT is( pg_temp.je_line('cash.safe_in', '11101'), 'D70000 C0', 'undepo_to_safe debits Safe 11101');
SELECT is( pg_temp.je_line('cash.safe_in', '1110'),  'D0 C70000', 'undepo_to_safe credits Undeposited 1110');
SELECT is( pg_temp.je_line('cash.safe_bank', '1112'),  'D30000 C0', 'safe_bank_deposit debits Bank 1112');
SELECT is( pg_temp.je_line('cash.safe_bank', '11101'), 'D0 C30000', 'safe_bank_deposit credits Safe 11101');
SELECT is( pg_temp.je_line('cash.safe_petty', '1111'),  'D10000 C0', 'safe_to_petty debits Petty 1111');
SELECT is( pg_temp.je_line('cash.safe_petty', '11101'), 'D0 C10000', 'safe_to_petty credits Safe 11101');
SELECT is( pg_temp.je_line('cash.safe_back', '1110'),  'D5000 C0', 'safe_to_undepo debits Undeposited 1110');
SELECT is( pg_temp.je_line('cash.safe_back', '11101'), 'D0 C5000', 'safe_to_undepo credits Safe 11101');
SELECT is( pg_temp.je_line('cash.safe_adj', '11101'), 'D2000 C0', 'adjustment_gain on 11101 debits the Safe');
SELECT is( pg_temp.je_line('cash.safe_short', '11101'), 'D0 C1500', 'adjustment_loss on 11101 credits the Safe');
SELECT ok( EXISTS(SELECT 1 FROM get_cash_wallet_balances_v5() WHERE account_code='11101'), 'balances include 11101');
SELECT cmp_ok(
  (SELECT count(*)::int FROM get_cash_wallet_ledger_v5('11101', CURRENT_DATE-1, CURRENT_DATE+1)), '>=', 5,
  'safe ledger returns the safe movements');
SELECT is(
  has_function_privilege('anon','get_cash_wallet_balances_v5()','EXECUTE'),
  false, 'anon has no EXECUTE on get_cash_wallet_balances_v5');

-- ── Task 9: analysis RPC ──────────────────────────────────────────────────────
SELECT ok( (get_cash_wallet_analysis_v3(CURRENT_DATE-31, CURRENT_DATE+1)) ? 'revenue_by_shift',
  'analysis payload has revenue_by_shift key');
SELECT is( has_function_privilege('anon','get_cash_wallet_analysis_v3(date,date)','EXECUTE'), false,
  'anon has no EXECUTE on get_cash_wallet_analysis_v3');

-- ── Task 22: stricter accounting.cash.adjust gate (adjustments + boss withdrawal) ──
-- Re-stub: caller has cash.write but NOT cash.adjust.
CREATE OR REPLACE FUNCTION public.has_permission(p_uid uuid, p_perm text)
RETURNS boolean LANGUAGE sql AS $$ SELECT p_perm <> 'accounting.cash.adjust' $$;

SELECT throws_ok(
  $q$ SELECT record_cash_wallet_movement_v4('adjustment_gain',5000,CURRENT_DATE,'over',
        'b0000001-0000-0000-0000-000000000001','1111') $q$,
  'P0001', NULL, 'adjustment_gain denied without cash.adjust');
SELECT throws_ok(
  $q$ SELECT record_cash_wallet_movement_v4('boss_withdrawal',5000,CURRENT_DATE,'boss',
        'b0000002-0000-0000-0000-000000000002',NULL) $q$,
  'P0001', NULL, 'boss_withdrawal denied without cash.adjust');
SELECT isnt(
  record_cash_wallet_movement_v4('undepo_to_petty',5000,CURRENT_DATE,'ok',
        'b0000003-0000-0000-0000-000000000003',NULL),
  NULL, 'undepo_to_petty still allowed with only cash.write');

-- ── Lot 1 : les trois RPC de lecture refusent sans accounting.cash.read ───────
-- Avant le bump 20260802000006 elles etaient SECURITY DEFINER sans aucun gate,
-- donc tout utilisateur connecte lisait les soldes des coffres, le detail des
-- mouvements et les retraits du patron. Le stub renvoie false sur la seule
-- permission de lecture pour prouver que c'est bien elle qui commande.
CREATE OR REPLACE FUNCTION public.has_permission(p_uid uuid, p_perm text)
RETURNS boolean LANGUAGE sql AS $$ SELECT p_perm <> 'accounting.cash.read' $$;

SELECT throws_ok(
  $q$ SELECT * FROM get_cash_wallet_balances_v5() $q$,
  '42501', NULL, 'balances refuse sans accounting.cash.read');
SELECT throws_ok(
  $q$ SELECT * FROM get_cash_wallet_ledger_v5('1110', CURRENT_DATE-1, CURRENT_DATE+1) $q$,
  '42501', NULL, 'ledger refuse sans accounting.cash.read');
SELECT throws_ok(
  $q$ SELECT get_cash_wallet_analysis_v3(CURRENT_DATE-31, CURRENT_DATE+1) $q$,
  '42501', NULL, 'analysis refuse sans accounting.cash.read');

SELECT * FROM finish();
ROLLBACK;
