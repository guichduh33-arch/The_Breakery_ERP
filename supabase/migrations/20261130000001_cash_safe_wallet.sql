-- 20261130000001_cash_safe_wallet.sql
--
-- Coffre physique : un second compte « non déposé », distinct de 1110.
-- Décision de Mamat du 2026-11-30 (option B) : l'argent liquide rangé au coffre
-- vit sur son propre compte, alimenté et vidé par des mouvements de coffre
-- manuels. Les ventes en espèces restent sur 1110 ; rien ne change dans la
-- caisse du shift.
--
-- Code `11101` : les codes 1110 à 1119 sont tous pris (1119 = Cash Drawer en
-- dev). Le préfixe `111` garde le compte en trésorerie pour le bilan
-- (famille `get_balance_sheet`, `code LIKE '111%'`) et pour le grand livre des
-- coffres (famille `get_cash_wallet_ledger`). `cash_flow_section = 'none'` :
-- c'est de la trésorerie, sinon le cash flow le compterait deux fois.
--
-- Additif : les versions précédentes restent en place jusqu'à la publication du
-- back-office ; leur retrait est la migration suivante.
--
-- Corps de départ relevés le 2026-11-30, identiques en dev et en prod aux fins
-- de ligne près (md5 sans CR) :
--   record_cash_wallet_movement_v2  → v3 : 4 mouvements de coffre + ajustement
--   get_cash_wallet_balances_v4     → v5 : liste des coffres + 11101
--   _dashboard_cash_on_hand_v2      → v3 : liste des coffres + 11101
--   get_dashboard_overview_v8       → v9 : appelle _dashboard_cash_on_hand_v3

-- 1. Compte et mapping -------------------------------------------------------

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM accounts WHERE code = '11101' AND (
       name <> 'Undeposited Funds – Safe' OR account_type <> 'asset'
       OR account_class <> 1 OR balance_type <> 'debit'
       OR cash_flow_section <> 'none' OR NOT is_active OR NOT is_postable
       OR deleted_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'account_11101_conflict';
  END IF;
  IF EXISTS (SELECT 1 FROM accounting_mappings
              WHERE mapping_key = 'CASH_WALLET_SAFE' AND account_code <> '11101') THEN
    RAISE EXCEPTION 'cash_wallet_safe_mapping_conflict';
  END IF;
END $$;

INSERT INTO accounts (code, name, account_type, account_class, balance_type,
                      cash_flow_section, is_active, is_postable, is_system)
SELECT '11101', 'Undeposited Funds – Safe', 'asset', 1, 'debit',
       'none', true, true, true
WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE code = '11101');

INSERT INTO accounting_mappings (mapping_key, account_code, description, is_active)
SELECT 'CASH_WALLET_SAFE', '11101', 'Cash kept in the physical safe, not yet deposited', true
WHERE NOT EXISTS (SELECT 1 FROM accounting_mappings WHERE mapping_key = 'CASH_WALLET_SAFE');

-- 2. record_cash_wallet_movement_v3 -------------------------------------------

CREATE OR REPLACE FUNCTION public.record_cash_wallet_movement_v3(p_movement_type text, p_amount numeric, p_movement_date date, p_remark text, p_idempotency_key uuid, p_wallet_code text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor_profile UUID := _current_profile_id();  -- audit_logs.actor_id = user_profiles.id, jamais auth.uid()
  v_uid        UUID := auth.uid();
  v_existing   UUID;
  v_dr_key     TEXT;
  v_cr_key     TEXT;
  v_dr_acc     UUID;
  v_cr_acc     UUID;
  v_wallet_key TEXT;
  v_entry_no   TEXT;
  v_je_id      UUID;
  v_label      TEXT;
BEGIN
  -- Base permission gate (defense in depth on top of UI gate)
  IF NOT public.has_permission(v_uid, 'accounting.cash.write') THEN
    RAISE EXCEPTION 'permission_denied: accounting.cash.write required' USING ERRCODE = 'P0001';
  END IF;

  -- Stricter gate for adjustments + Boss withdrawal (spec §3/§6).
  IF p_movement_type IN ('adjustment_gain', 'adjustment_loss', 'boss_withdrawal') THEN
    IF NOT public.has_permission(v_uid, 'accounting.cash.adjust') THEN
      RAISE EXCEPTION 'permission_denied: accounting.cash.adjust required for %', p_movement_type
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'P0001';
  END IF;

  SELECT je_id INTO v_existing FROM cash_movement_idempotency_keys
    WHERE idempotency_key = p_idempotency_key;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  IF p_movement_type IN ('adjustment_gain', 'adjustment_loss') THEN
    v_wallet_key := CASE p_wallet_code
      WHEN '1110'  THEN 'CASH_WALLET_UNDEPOSITED'
      WHEN '11101' THEN 'CASH_WALLET_SAFE'
      WHEN '1111'  THEN 'CASH_WALLET_PETTY'
      WHEN '1117'  THEN 'CASH_WALLET_SMALL_MONEY'
      ELSE NULL END;
    IF v_wallet_key IS NULL THEN
      RAISE EXCEPTION 'adjustment requires p_wallet_code in (1110,11101,1111,1117)' USING ERRCODE = 'P0001';
    END IF;
    IF p_remark IS NULL OR length(trim(p_remark)) = 0 THEN
      RAISE EXCEPTION 'adjustment requires a remark (reason)' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT dr, cr, lbl INTO v_dr_key, v_cr_key, v_label FROM (VALUES
    ('undepo_to_petty',  'CASH_WALLET_PETTY',          'CASH_WALLET_UNDEPOSITED',     'Transfer Undeposited → Petty Cash'),
    ('petty_to_undepo',  'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_PETTY',           'Transfer Petty Cash → Undeposited'),
    ('bank_deposit',     'CASH_BANK_OPERATING',        'CASH_WALLET_UNDEPOSITED',     'Bank deposit'),
    ('boss_withdrawal',  'OWNER_DRAWING',              'CASH_WALLET_UNDEPOSITED',     'Boss withdrawal'),
    ('small_money_lend', 'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_SMALL_MONEY',     'Small Money lends to Undeposited'),
    ('small_money_repay','CASH_WALLET_SMALL_MONEY',    'CASH_WALLET_UNDEPOSITED',     'Repay Small Money'),
    ('undepo_to_safe',   'CASH_WALLET_SAFE',           'CASH_WALLET_UNDEPOSITED',     'Transfer Undeposited → Safe'),
    ('safe_to_undepo',   'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_SAFE',            'Transfer Safe → Undeposited'),
    ('safe_to_petty',    'CASH_WALLET_PETTY',          'CASH_WALLET_SAFE',            'Transfer Safe → Petty Cash'),
    ('safe_bank_deposit','CASH_BANK_OPERATING',        'CASH_WALLET_SAFE',            'Bank deposit from Safe'),
    ('adjustment_gain',  v_wallet_key,                 'SHIFT_CASH_VARIANCE_INCOME',  'Cash count overage'),
    ('adjustment_loss',  'SHIFT_CASH_VARIANCE_EXPENSE', v_wallet_key,                 'Cash count shortage')
  ) AS m(mt, dr, cr, lbl) WHERE m.mt = p_movement_type;

  IF v_dr_key IS NULL OR v_cr_key IS NULL THEN
    RAISE EXCEPTION 'unknown movement_type: %', p_movement_type USING ERRCODE = 'P0001';
  END IF;

  PERFORM check_fiscal_period_open(p_movement_date);

  v_dr_acc := resolve_mapping_account(v_dr_key);
  v_cr_acc := resolve_mapping_account(v_cr_key);
  v_entry_no := next_journal_entry_number(p_movement_date);

  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by
  ) VALUES (
    v_entry_no, p_movement_date,
    v_label || COALESCE(' — ' || left(p_remark, 80), ''),
    'cash_movement', p_idempotency_key,
    'posted', p_amount, p_amount, v_actor_profile
  ) RETURNING id INTO v_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_dr_acc, p_amount, 0, COALESCE(p_remark, v_label)),
    (v_je_id, v_cr_acc, 0, p_amount, COALESCE(p_remark, v_label));

  INSERT INTO cash_movement_idempotency_keys (idempotency_key, je_id)
    VALUES (p_idempotency_key, v_je_id);

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor_profile, 'cash.wallet_movement', 'journal_entries', v_je_id,
          jsonb_build_object('movement_type', p_movement_type, 'amount', p_amount,
                             'date', p_movement_date, 'remark', p_remark));

  RETURN v_je_id;
EXCEPTION WHEN unique_violation THEN
  SELECT je_id INTO v_existing FROM cash_movement_idempotency_keys
    WHERE idempotency_key = p_idempotency_key;
  RETURN v_existing;
END $function$;

COMMENT ON FUNCTION public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text) IS
  'Coffres : poste une JE équilibrée pour un mouvement de coffre (Undeposited / Safe / Petty / Small Money), idempotente sur p_idempotency_key, portes accounting.cash.write (+ accounting.cash.adjust), période fiscale gardée. Distincte de record_cash_movement (mouvement de session). v3 (2026-11-30) : coffre physique 11101 (CASH_WALLET_SAFE) — undepo_to_safe, safe_to_undepo, safe_to_petty, safe_bank_deposit, ajustement de comptage.';

REVOKE ALL ON FUNCTION public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text) TO authenticated, service_role;

-- 3. get_cash_wallet_balances_v5 ----------------------------------------------

CREATE OR REPLACE FUNCTION public.get_cash_wallet_balances_v5()
 RETURNS TABLE(account_code text, account_name text, balance numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT has_permission(auth.uid(), 'accounting.cash.read') THEN
    RAISE EXCEPTION 'permission denied: accounting.cash.read' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT a.code, a.name,
         COALESCE(SUM(jel.debit - jel.credit) FILTER (WHERE je.id IS NOT NULL), 0)::numeric AS balance
  FROM accounts a
  LEFT JOIN reporting_private.closed_shift_journal_lines_v1 jel ON jel.account_id = a.id
  LEFT JOIN reporting_private.closed_shift_journal_entries_v1 je ON je.id = jel.journal_entry_id AND je.status = 'posted'
  WHERE a.code IN ('1110','11101','1111','1117','1118','1119')
  GROUP BY a.code, a.name
  ORDER BY a.code;
END $function$;

REVOKE ALL ON FUNCTION public.get_cash_wallet_balances_v5() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_cash_wallet_balances_v5() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_cash_wallet_balances_v5() TO authenticated, service_role;

-- 4. _dashboard_cash_on_hand_v3 (helper interne, jamais appelé par le client) ---

CREATE OR REPLACE FUNCTION public._dashboard_cash_on_hand_v3()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_out JSONB;
BEGIN
  WITH wallets AS (
    SELECT a.code, a.name,
           COALESCE(SUM(CASE WHEN je.id IS NOT NULL THEN jel.debit - jel.credit ELSE 0 END), 0)::numeric AS balance
      FROM accounts a
      LEFT JOIN reporting_private.closed_shift_journal_lines_v1 jel ON jel.account_id = a.id
      LEFT JOIN reporting_private.closed_shift_journal_entries_v1 je
             ON je.id = jel.journal_entry_id AND je.status = 'posted'
     WHERE a.code IN ('1110', '11101', '1111', '1117')
     GROUP BY a.code, a.name
  ),
  drawer AS (
    SELECT COALESCE(SUM(
             s.opening_cash + s.cash_in_total - s.cash_out_total
             + COALESCE((SELECT SUM(op.amount)
                           FROM order_payments op
                           JOIN orders o ON o.id = op.order_id
                          WHERE o.session_id = s.id
                            AND o.status IN ('paid', 'completed')
                            AND op.method = 'cash'), 0)
           ), 0) AS expected
      FROM pos_sessions s
     WHERE s.status = 'open' AND public.is_business_owner_v1()
  )
  SELECT jsonb_build_object(
           'value',      COALESCE((SELECT SUM(balance) FROM wallets), 0),
           'drawer',     CASE WHEN public.is_business_owner_v1() THEN (SELECT expected FROM drawer) END,
           'safe',       CASE WHEN public.is_business_owner_v1() THEN COALESCE((SELECT SUM(balance) FROM wallets), 0)
                           - (SELECT expected FROM drawer) END,
           'is_derived', public.is_business_owner_v1(),
           'wallets',    COALESCE((SELECT jsonb_agg(jsonb_build_object(
                            'code', code, 'name', name, 'balance', balance
                          ) ORDER BY code) FROM wallets), '[]'::jsonb))
    INTO v_out;

  RETURN v_out;
END;
$function$;

REVOKE ALL ON FUNCTION public._dashboard_cash_on_hand_v3() FROM PUBLIC;
REVOKE ALL ON FUNCTION public._dashboard_cash_on_hand_v3() FROM anon;
REVOKE ALL ON FUNCTION public._dashboard_cash_on_hand_v3() FROM authenticated;
GRANT EXECUTE ON FUNCTION public._dashboard_cash_on_hand_v3() TO service_role;

-- 5. get_dashboard_overview_v9 -------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_dashboard_overview_v9()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tz     TEXT;
  v_today  DATE;
  v_kpis   JSONB;
  v_rev    JSONB;
  v_hourly JSONB;
  v_sp     JSONB;
  v_cost   JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.read') THEN
    RAISE EXCEPTION 'permission denied: reports.read required'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;
  v_today := (now() AT TIME ZONE v_tz)::date;

  v_kpis   := _dashboard_kpis_v3(v_tz, v_today);
  v_rev    := _dashboard_revenue_series_v2(v_tz, v_today);
  v_hourly := _dashboard_hourly_v2(v_tz, v_today);
  v_sp     := _dashboard_share_payments_v4(v_tz, v_today);

  IF public.can_view_stock_v2() AND has_permission(auth.uid(), 'reports.financial.read') THEN
    v_cost := _dashboard_cost_mtd_v3(v_tz, v_today);
  ELSE
    v_kpis := jsonb_set(v_kpis, '{gross_margin}', jsonb_build_object(
      'restricted', TRUE, 'value', NULL, 'vs_yesterday_pt', NULL,
      'vs_d7_pt', NULL, 'basis', NULL, 'cost_coverage_pct', NULL));
    v_cost := jsonb_build_object(
      'restricted', TRUE, 'cogs_total', NULL, 'opex_total', NULL,
      'sales_mtd', NULL, 'cogs_pct_of_sales', NULL, 'opex_pct_of_sales', NULL,
      'total', NULL, 'cost_per_basket', NULL, 'lines', '[]'::jsonb);
  END IF;

  IF has_permission(auth.uid(), 'accounting.cash.read') THEN
    v_kpis := jsonb_set(v_kpis, '{cash_on_hand}', _dashboard_cash_on_hand_v3());
  ELSE
    v_kpis := jsonb_set(v_kpis, '{cash_on_hand}',
                jsonb_build_object('value', NULL, 'restricted', TRUE,
                                   'wallets', '[]'::jsonb));
  END IF;

  RETURN jsonb_build_object(
    'kpis',                v_kpis,
    'revenue_30d',         v_rev    -> 'series',
    'revenue_30d_summary', v_rev    -> 'summary',
    'hourly_sales',        v_hourly -> 'series',
    'hourly_peak',         v_hourly -> 'peak',
    'revenue_share',       v_sp     -> 'revenue_share',
    'payments',            v_sp     -> 'payments',
    'cost_mtd',            v_cost,
    'generated_at',        now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_dashboard_overview_v9() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_dashboard_overview_v9() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_dashboard_overview_v9() TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
