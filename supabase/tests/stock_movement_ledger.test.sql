-- supabase/tests/stock_movement_ledger.test.sql
-- pgTAP for get_stock_movement_ledger_v6 (fiche de stock).
-- Run via MCP execute_sql inside a BEGIN/ROLLBACK envelope (Docker retired).
--
-- Covers: auth + permission gate (deny / inventory.read / reports.inventory.read OR-branch),
-- per-product running balance seeded by opening, incoming/outgoing split, price +
-- movement_amount + product_group, truncated flag, REVOKE (anon cannot execute).

BEGIN;
SELECT plan(18);

-- ── Fixtures ───────────────────────────────────────────────────────────────
-- A brand-new product (no prior movements) → deterministic opening balance.
INSERT INTO products (id, sku, name, category_id, retail_price, cost_price, unit, is_active)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'TST-LEDGER', 'ZZ Ledger Test',
  (SELECT id FROM categories ORDER BY name LIMIT 1),
  1000, 100, 'kg', true
);

-- S1-05 : une vente valorisée émet désormais son coût des ventes, donc exige
-- une période fiscale ouverte à sa date. 2025 n'en a pas : on en pose une.
INSERT INTO fiscal_periods (period_start, period_end, status)
VALUES ('2025-06-01', '2025-06-30', 'open') ON CONFLICT (period_end) DO NOTHING;

-- Pre-range opening: +10 before p_start (2025-06-01). sale rows carry a reference_id
-- (chk_stock_movements_reference_required_for_orders).
INSERT INTO stock_movements (product_id, movement_type, quantity, unit, reference_type, reference_id, reason, created_by, created_at, metadata)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'purchase', 10, 'kg', 'admin_action', NULL,                'seed opening', '00000000-0000-0000-0000-000000000001', '2025-01-01T00:00:00Z', '{}'),
-- In-range: sale -3, purchase +5, sale -2  → balances 7, 12, 10
  ('11111111-1111-1111-1111-111111111111', 'sale',     -3, 'kg', 'orders',       gen_random_uuid(),   NULL,           '00000000-0000-0000-0000-000000000001', '2025-06-01T08:00:00Z', '{}'),
  ('11111111-1111-1111-1111-111111111111', 'purchase',  5, 'kg', 'admin_action', NULL,                'restock',      '00000000-0000-0000-0000-000000000001', '2025-06-01T09:00:00Z', '{}'),
  ('11111111-1111-1111-1111-111111111111', 'sale',     -2, 'kg', 'orders',       gen_random_uuid(),   NULL,           '00000000-0000-0000-0000-000000000001', '2025-06-01T10:00:00Z', '{}');

-- ── T1: auth required ────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{}', true);
SELECT throws_ok(
  $$ SELECT get_stock_movement_ledger_v6('2025-06-01','2025-06-30') $$,
  'P0003', 'stock_visibility_required', 'T1 stock ledger requires an identity holding reports.inventory.read');

-- ── T2: no permission (cashier) ──────────────────────────────────────────────
-- Refus posé par dérogation (ADR-039) : le test ne dépend pas de la matrice vivante.
INSERT INTO user_permission_overrides (user_profile_id, permission_code, is_granted, reason)
VALUES ('00000000-0000-0000-0000-000000000002', 'reports.inventory.read', false, 'pgtap')
ON CONFLICT (user_profile_id, permission_code) DO UPDATE SET is_granted = false, expires_at = NULL;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SELECT throws_ok(
  $$ SELECT get_stock_movement_ledger_v6('2025-06-01','2025-06-30') $$,
  'P0003', 'stock_visibility_required', 'T2 cashier cannot read the stock ledger');

-- ── T3-T12: owner (inventory.read) ───────────────────────────────────────────
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

SELECT lives_ok(
  $$ SELECT get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111') $$,
  'T3 owner can execute');

SELECT is(
  (get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->>'row_count'),
  '3', 'T4 row_count = 3');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'beginning_qty')::numeric),
  10::numeric, 'T5 line0 beginning_qty = opening 10');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'outgoing_qty')::numeric),
  3::numeric, 'T6 line0 outgoing_qty = 3');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'balance_qty')::numeric),
  7::numeric, 'T7 line0 balance_qty = 7');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'movement_amount')::numeric),
  -300::numeric, 'T8 line0 movement_amount = -300');

SELECT is(
  (get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'product_group'),
  (SELECT name FROM categories ORDER BY name LIMIT 1), 'T9 product_group = category name');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->0->>'price')::numeric),
  100::numeric, 'T10 line0 price = cost_price 100');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->1->>'incoming_qty')::numeric),
  5::numeric, 'T11 line1 incoming_qty = 5');

SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111')->'lines'->2->>'balance_qty')::numeric),
  10::numeric, 'T12 line2 balance_qty = 10');

-- ── T13-T14: truncation guard ────────────────────────────────────────────────
SELECT is(
  (get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111', NULL, NULL, 1)->>'truncated'),
  'true', 'T13 truncated=true when limit exceeded');
SELECT is(
  (get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111', NULL, NULL, 1)->>'row_count'),
  '1', 'T14 row_count clamped to limit 1');

-- ── T17-T18: le filtre de type ne fausse pas le solde (audit des rapports,
-- lot C, 2026-12-05). Filtré sur « purchase », la seule ligne est le +5 de
-- 09:00 : le stock juste avant vaut 10 − 3 = 7, juste après 12. La v5 cumulait
-- les seuls achats et rendait 10 puis 15.
SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111', 'purchase')->'lines'->0->>'beginning_qty')::numeric),
  7::numeric, 'T17 filtered by type: opening = real stock before the movement');
SELECT is(
  ((get_stock_movement_ledger_v6('2025-06-01','2025-06-30','11111111-1111-1111-1111-111111111111', 'purchase')->'lines'->0->>'balance_qty')::numeric),
  12::numeric, 'T18 filtered by type: balance = real stock after the movement');

-- ── T15: REVOKE — anon cannot execute ────────────────────────────────────────
SELECT ok(
  NOT has_function_privilege('anon',
    'get_stock_movement_ledger_v6(text,text,uuid,text,uuid,int)', 'EXECUTE'),
  'T15 anon cannot execute');

-- ── T16: reports.inventory.read delegates the closed-day ledger (ADR-039) ────
UPDATE user_permission_overrides SET is_granted = true
 WHERE user_profile_id = '00000000-0000-0000-0000-000000000002' AND permission_code = 'reports.inventory.read';
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
SELECT lives_ok(
  $$ SELECT get_stock_movement_ledger_v6('2025-06-01','2025-06-30') $$,
  'T16 reports.inventory.read reveals the closed-day stock ledger to a non-Owner');

SELECT * FROM finish();
ROLLBACK;
