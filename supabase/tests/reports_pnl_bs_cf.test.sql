-- supabase/tests/reports_pnl_bs_cf.test.sql
-- Session 13 / Phase 6.A — pgTAP suite (T_RPT_FIN_01..12) for the 4 new
-- financial / market-basket report RPCs.
--
-- Pattern: BEGIN ... ROLLBACK envelope so this file leaves no state.
-- Seeds three journal entries:
--   JE1 : $100 cash sale  (Dr 1110 100, Cr 4100 100)
--   JE2 : $40 COGS        (Dr 5110  40, Cr 1141  40)
--   JE3 : $20 rent paid   (Dr 6112  20, Cr 1110  20)
-- Expected derivations (gross/net/balanced) tested below.

BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(14);

-- Pin the deployed generation before inspecting any balances or permissions.
-- Supabase may assign a different timestamp from the source migration.
CREATE TEMP TABLE bs_contract ON COMMIT DROP AS
WITH registry AS (
  SELECT version, name, array_to_string(statements, chr(10)) AS body,
         encode(sha256(convert_to(array_to_string(statements, chr(10)), 'UTF8')), 'hex') AS digest
  FROM supabase_migrations.schema_migrations
), markers AS (
  SELECT count(*) FILTER (WHERE digest = '41b0e8746e31b685612097c587a83e322d9ad1e16fd08e835aa2f145f13dd1f4') AS anchors,
         count(*) FILTER (WHERE name = 'balance_sheet_prior_results' AND digest = '8af833ac1c9e99f3e136ed14b8d4236d0ce2a06f53ed8119e23fcbb78da86233') AS installed,
         count(*) FILTER (WHERE version IN ('20261230005215','20261230000001')
           OR name = 'balance_sheet_prior_results' OR strpos(lower(body), 'get_balance_sheet_v8') > 0) AS candidates
  FROM registry
)
SELECT installed = 1 AS v8, anchors = 1 AND (installed,candidates) IN ((0,0),(1,1)) AS known
FROM markers;

DO $contract$
BEGIN
  IF NOT (SELECT known FROM bs_contract) THEN
    RAISE EXCEPTION 'Unknown or ambiguous balance sheet migration';
  END IF;
  IF NOT (
    WITH expected(fn, src) AS (
      SELECT 'get_balance_sheet_v7', 'cd5340eda04e3d1031ae83377cdd9ca56a299fee30e8b11910c82053de3c31ac'
      UNION ALL
      SELECT 'get_balance_sheet_v8', 'e5f8ebb315c758914a39f1494084887610cd9b2947659b9267e3bdc45cbb4059'
      FROM bs_contract WHERE v8
    ), actual AS (
      SELECT * FROM pg_proc WHERE pronamespace = 'public'::regnamespace
        AND proname IN ('get_balance_sheet_v7','get_balance_sheet_v8')
    )
    SELECT count(*) = (SELECT count(*) FROM expected)
      AND bool_and((p.oid = to_regprocedure('public.' || e.fn || '(date)')
        AND p.prorettype = 'jsonb'::regtype AND NOT p.proretset
        AND p.prosecdef AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres'
        AND p.proconfig = CASE e.fn WHEN 'get_balance_sheet_v7' THEN ARRAY['search_path=public']
                               ELSE ARRAY['search_path=pg_catalog, public, pg_temp'] END
        AND encode(sha256(convert_to(p.prosrc,'UTF8')), 'hex') = e.src
        AND has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND has_function_privilege('service_role',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT EXISTS (
          SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          WHERE a.grantee <> p.proowner AND (a.is_grantable OR a.grantee = 0
            OR pg_get_userbyid(a.grantee) NOT IN ('authenticated','service_role'))
        )) IS TRUE)
    FROM expected e FULL JOIN actual p ON p.proname = e.fn
  ) THEN
    RAISE EXCEPTION 'Mixed balance sheet versions, unexpected definition or ACL';
  END IF;
END $contract$;

CREATE FUNCTION pg_temp.report_bs(d date) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF (SELECT v8 FROM pg_temp.bs_contract) THEN
    RETURN public.get_balance_sheet_v8(d);
  END IF;
  RETURN public.get_balance_sheet_v7(d);
END $$;

-- S58 repair: get_profit_loss_v1/get_balance_sheet_v1 were dropped and bumped to
-- _v2 (gate: reports.financial.read, SECURITY DEFINER). Set an auth context that
-- holds that permission so the gated RPCs don't RAISE 42501.
DO $fixture$
DECLARE v_auth UUID;
BEGIN
  SELECT up.auth_user_id INTO v_auth FROM user_profiles up
   WHERE up.deleted_at IS NULL AND up.auth_user_id IS NOT NULL
     AND has_permission(up.auth_user_id, 'reports.financial.read')
   -- Les comptes 114x sont réservés au propriétaire (20261105000028) : un
   -- LIMIT 1 sans ordre tombait sur un ADMIN selon l'ordre physique de la base.
   ORDER BY (up.role_code = 'SUPER_ADMIN') DESC, up.created_at LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', v_auth::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_auth)::text, true);
END $fixture$;

-- ============================================================
-- T_RPT_FIN_01..04 — RPC existence
-- ============================================================
SELECT has_function(
  'public', 'get_profit_loss_v6', ARRAY['date','date','uuid'],
  'T_RPT_FIN_01 — get_profit_loss_v6 exists'
);
SELECT has_function(
  'public', 'get_balance_sheet_v7', ARRAY['date'],
  'T_RPT_FIN_02 — get_balance_sheet_v7 exists'
);
SELECT has_function(
  'public', 'get_cash_flow_v6', ARRAY['date','date'],
  'T_RPT_FIN_03 — get_cash_flow_v6 exists'
);
SELECT has_function(
  'public', 'get_basket_analysis_v7', ARRAY['date','date','integer','jsonb'],
  'T_RPT_FIN_04 — get_basket_analysis_v7 exists'
);

-- ============================================================
-- Baseline capture (S58 repair): the dev DB is not empty — CYE is a YTD
-- cumulative that includes every real posted JE. Capture it BEFORE the seed
-- so T_RPT_FIN_08 can assert the DELTA (+40) instead of an absolute value
-- that only held on a virgin S13 database. Intent unchanged: the 3 seeded
-- JEs must move CYE by exactly net profit = 40.
-- ============================================================
DO $baseline$
BEGIN
  PERFORM set_config('breakery.cye_before',
    ((pg_temp.report_bs(CURRENT_DATE))->'equity'->>'current_year_earnings'), true);
  -- S77 : même réparation pour T_RPT_FIN_05..07 — la base dev vivante poste de
  -- vraies JE le jour même (ventes POS, suite vitest), les absolus 100/40/40 ne
  -- tenaient que sur base vierge. Capture avant seed, assertions en DELTA.
  PERFORM set_config('breakery.pl_rev_before',
    ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->'revenue'->>'total'), true);
  PERFORM set_config('breakery.pl_cogs_before',
    ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->'cogs'->>'total'), true);
  PERFORM set_config('breakery.pl_net_before',
    ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->>'net_profit'), true);
  -- Même raison pour le cash flow : une vente POS postée aujourd'hui déplace
  -- déjà la trésorerie, un absolu ne tiendrait pas.
  PERFORM set_config('breakery.cf_net_before',
    ((get_cash_flow_v6(CURRENT_DATE, CURRENT_DATE))->>'net_change_in_cash'), true);
END $baseline$;

-- ============================================================
-- Seed data
-- ============================================================
DO $seed$
DECLARE
  v_cash  UUID;
  v_rev   UUID;
  v_cogs  UUID;
  v_inv   UUID;
  v_rent  UUID;
  v_je    UUID;
BEGIN
  SELECT id INTO v_cash FROM accounts WHERE code='1110';
  SELECT id INTO v_rev  FROM accounts WHERE code='4100';
  SELECT id INTO v_cogs FROM accounts WHERE code='5110';
  SELECT id INTO v_inv  FROM accounts WHERE code='1141';
  SELECT id INTO v_rent FROM accounts WHERE code='6112';

  INSERT INTO journal_entries(entry_number, entry_date, description, reference_type, reference_id, status, total_debit, total_credit)
    VALUES ('PGTAP-FIN-1', CURRENT_DATE, 'cash sale', 'manual', gen_random_uuid(), 'posted', 100, 100)
    RETURNING id INTO v_je;
  INSERT INTO journal_entry_lines(journal_entry_id, account_id, debit, credit) VALUES
    (v_je, v_cash, 100, 0),
    (v_je, v_rev,  0,   100);

  INSERT INTO journal_entries(entry_number, entry_date, description, reference_type, reference_id, status, total_debit, total_credit)
    VALUES ('PGTAP-FIN-2', CURRENT_DATE, 'cogs', 'manual', gen_random_uuid(), 'posted', 40, 40)
    RETURNING id INTO v_je;
  INSERT INTO journal_entry_lines(journal_entry_id, account_id, debit, credit) VALUES
    (v_je, v_cogs, 40, 0),
    (v_je, v_inv,  0,  40);

  INSERT INTO journal_entries(entry_number, entry_date, description, reference_type, reference_id, status, total_debit, total_credit)
    VALUES ('PGTAP-FIN-3', CURRENT_DATE, 'rent', 'manual', gen_random_uuid(), 'posted', 20, 20)
    RETURNING id INTO v_je;
  INSERT INTO journal_entry_lines(journal_entry_id, account_id, debit, credit) VALUES
    (v_je, v_rent, 20, 0),
    (v_je, v_cash, 0,  20);
END $seed$;

-- ============================================================
-- T_RPT_FIN_05..07 — P&L math
-- ============================================================
SELECT is(
  ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->'revenue'->>'total')::NUMERIC
    - current_setting('breakery.pl_rev_before')::NUMERIC,
  100::NUMERIC,
  'T_RPT_FIN_05 — P&L revenue moved by seeded sale (+100)'
);
SELECT is(
  ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->'cogs'->>'total')::NUMERIC
    - current_setting('breakery.pl_cogs_before')::NUMERIC,
  40::NUMERIC,
  'T_RPT_FIN_06 — P&L COGS moved by seeded entry (+40)'
);
SELECT is(
  ((get_profit_loss_v6(CURRENT_DATE, CURRENT_DATE))->>'net_profit')::NUMERIC
    - current_setting('breakery.pl_net_before')::NUMERIC,
  40::NUMERIC,
  'T_RPT_FIN_07 — P&L net profit moved by 100 - 40 - 20 = +40'
);

-- ============================================================
-- T_RPT_FIN_08..09 — Balance Sheet math + balanced
-- ============================================================
SELECT is(
  ((pg_temp.report_bs(CURRENT_DATE))->'equity'->>'current_year_earnings')::NUMERIC
    - current_setting('breakery.cye_before')::NUMERIC,
  40::NUMERIC,
  'T_RPT_FIN_08 — Balance Sheet CYE moved by seeded net profit (+40)'
);
SELECT ok(
  ((pg_temp.report_bs(CURRENT_DATE))->>'balanced')::BOOLEAN,
  'T_RPT_FIN_09 — Balance Sheet is balanced (A = L + E + CYE)'
);

-- A true flag alone cannot certify a balanced report.
SELECT is((bs->>'delta')::numeric, 0::numeric, 'Global balance delta is zero')
FROM (SELECT pg_temp.report_bs(CURRENT_DATE) AS bs) r;
SELECT is((bs#>>'{assets,total}')::numeric - (bs#>>'{liabilities,total}')::numeric
          - (bs#>>'{equity,total}')::numeric, 0::numeric, 'Global statement totals reconcile')
FROM (SELECT pg_temp.report_bs(CURRENT_DATE) AS bs) r;

-- ============================================================
-- T_RPT_FIN_10..11 — Cash Flow : la réconciliation est une identité
-- ============================================================
-- Les trois JE seedées déplacent la trésorerie de +80 (JE1 +100, JE3 -20 ;
-- JE2 n'y touche pas). En v3 le total des trois sections vaut cette variation
-- par construction — ce n'est plus `net_change := operating_total`, qui pouvait
-- rendre un chiffre au signe faux (juillet 2026 : -515 546 contre +628 554).
SELECT is(
  ((get_cash_flow_v6(CURRENT_DATE, CURRENT_DATE))->>'net_change_in_cash')::NUMERIC
    - current_setting('breakery.cf_net_before')::NUMERIC,
  80::NUMERIC,
  'T_RPT_FIN_10 — Cash Flow net change moved by the seeded entries (+100 -20 = +80)'
);
SELECT is(
  ((get_cash_flow_v6(CURRENT_DATE, CURRENT_DATE))->>'net_change_in_cash')::NUMERIC,
  ((get_cash_flow_v6(CURRENT_DATE, CURRENT_DATE))->>'cash_end')::NUMERIC
    - ((get_cash_flow_v6(CURRENT_DATE, CURRENT_DATE))->>'cash_start')::NUMERIC,
  'T_RPT_FIN_11 — Cash Flow réconcilie : net change = cash_end - cash_start'
);

-- ============================================================
-- T_RPT_FIN_12 — Basket analysis runs on empty window
-- ============================================================
SELECT lives_ok(
  $$SELECT * FROM public.get_basket_analysis_v7(CURRENT_DATE, CURRENT_DATE, 10)$$,
  'T_RPT_FIN_12 — get_basket_analysis_v7 runs without error on empty window'
);

SELECT * FROM finish();
ROLLBACK;
