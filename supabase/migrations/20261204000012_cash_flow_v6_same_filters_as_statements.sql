-- 20261204000012_cash_flow_v6_same_filters_as_statements.sql
--
-- Audit des rapports, lot B (2026-12-04) — le tableau des flux de trésorerie
-- lit les MÊMES écritures que le compte de résultat.
--
-- `get_cash_flow_v5` lisait toutes les écritures validées. Deux familles y
-- restaient :
--   · la clôture annuelle (`reference_type = 'year_close'`), que le P&L
--     (`get_profit_loss`) écarte. Elle solde les classes 4/5/6 contre 3200.
--     Sur une période qui contient le 31 décembre, elle annulait le résultat
--     net du flux et faisait passer le bénéfice de l'année de la section
--     « operating » à la section « financing ». Le bilan, lui, la garde : il
--     en a besoin pour porter le résultat en 3200. Elle ne touche aucun compte
--     de trésorerie, donc les soldes de trésorerie restent ceux du bilan ;
--   · la contre-passation `sale_void` d'une commande déjà remboursée (le
--     doublon annulation + remboursement que le P&L et le bilan dédupliquent).
-- Résultat : le résultat net du flux et sa trésorerie de fin pouvaient
-- différer du P&L et du bilan de la même période.
--
-- v6 applique les deux exclusions aux trois requêtes (sections, résultat et
-- variations, soldes de trésorerie). Une écriture est retirée ENTIÈRE : toute
-- écriture équilibrée, l'identité operating + investing + financing =
-- cash_end − cash_start reste vraie par construction.
--
-- Le corps part de `pg_get_functiondef(get_cash_flow_v5)` (dev, 2026-12-04).
-- Seuls le nom et ces trois clauses WHERE changent.

CREATE OR REPLACE FUNCTION public.get_cash_flow_v6(p_date_start date, p_date_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_net_profit       NUMERIC(14,2) := 0;
  v_revenue          NUMERIC(14,2) := 0;
  v_cogs             NUMERIC(14,2) := 0;
  v_opex             NUMERIC(14,2) := 0;
  v_delta_ar         NUMERIC(14,2) := 0;
  v_delta_ap         NUMERIC(14,2) := 0;
  v_delta_inv        NUMERIC(14,2) := 0;
  v_other            NUMERIC(14,2) := 0;
  v_operating_total  NUMERIC(14,2) := 0;
  v_investing_total  NUMERIC(14,2) := 0;
  v_financing_total  NUMERIC(14,2) := 0;
  v_cash_start       NUMERIC(14,2) := 0;
  v_cash_end         NUMERIC(14,2) := 0;
  v_net_change       NUMERIC(14,2) := 0;
  v_prior_end        DATE;
BEGIN
  PERFORM public.assert_statements_visible_v1();
  IF NOT has_permission(auth.uid(), 'reports.financial.read') THEN
    RAISE EXCEPTION 'permission denied: reports.financial.read required'
      USING ERRCODE = '42501';
  END IF;

  IF p_date_start IS NULL OR p_date_end IS NULL THEN
    RAISE EXCEPTION 'get_cash_flow_v3: p_date_start and p_date_end are required';
  END IF;
  IF p_date_start > p_date_end THEN
    RAISE EXCEPTION 'get_cash_flow_v3: p_date_start (%) must be <= p_date_end (%)',
      p_date_start, p_date_end;
  END IF;

  v_prior_end := (p_date_start - INTERVAL '1 day')::DATE;

  SELECT
    COALESCE(SUM(CASE WHEN a.cash_flow_section = 'operating' THEN (jel.credit - jel.debit) END), 0),
    COALESCE(SUM(CASE WHEN a.cash_flow_section = 'investing' THEN (jel.credit - jel.debit) END), 0),
    COALESCE(SUM(CASE WHEN a.cash_flow_section = 'financing' THEN (jel.credit - jel.debit) END), 0)
  INTO v_operating_total, v_investing_total, v_financing_total
  FROM reporting_private.closed_shift_journal_lines_v1 jel
  JOIN reporting_private.closed_shift_journal_entries_v1 je ON je.id = jel.journal_entry_id
  JOIN accounts a         ON a.id = jel.account_id
  WHERE je.status IN ('posted','locked')
    AND je.entry_date BETWEEN p_date_start AND p_date_end
    AND a.cash_flow_section <> 'none'
    AND je.reference_type IS DISTINCT FROM 'year_close'
    AND NOT (
      je.reference_type = 'sale_void'
      AND EXISTS (SELECT 1 FROM reporting_private.closed_shift_journal_entries_v1 jr JOIN refunds rf ON rf.id = jr.reference_id WHERE jr.reference_type = 'sale_refund' AND rf.order_id = je.reference_id)
    );

  SELECT
    COALESCE(SUM(CASE WHEN a.account_class = 4 THEN (jel.credit - jel.debit) END), 0),
    COALESCE(SUM(CASE WHEN a.account_class = 5 THEN (jel.debit - jel.credit) END), 0),
    COALESCE(SUM(CASE WHEN a.account_class = 6 THEN (jel.debit - jel.credit) END), 0),
    COALESCE(SUM(CASE WHEN a.code LIKE '113%' THEN -(jel.debit - jel.credit) END), 0),
    COALESCE(SUM(CASE WHEN a.code LIKE '114%' THEN -(jel.debit - jel.credit) END), 0),
    COALESCE(SUM(CASE WHEN a.code = '2141'    THEN  (jel.credit - jel.debit) END), 0)
  INTO v_revenue, v_cogs, v_opex, v_delta_ar, v_delta_inv, v_delta_ap
  FROM reporting_private.closed_shift_journal_lines_v1 jel
  JOIN reporting_private.closed_shift_journal_entries_v1 je ON je.id = jel.journal_entry_id
  JOIN accounts a         ON a.id = jel.account_id
  WHERE je.status IN ('posted','locked')
    AND je.entry_date BETWEEN p_date_start AND p_date_end
    AND je.reference_type IS DISTINCT FROM 'year_close'
    AND NOT (
      je.reference_type = 'sale_void'
      AND EXISTS (SELECT 1 FROM reporting_private.closed_shift_journal_entries_v1 jr JOIN refunds rf ON rf.id = jr.reference_id WHERE jr.reference_type = 'sale_refund' AND rf.order_id = je.reference_id)
    );

  v_net_profit := (v_revenue - v_cogs - v_opex)::NUMERIC(14,2);

  v_other := (v_operating_total
              - (v_net_profit + v_delta_ar + v_delta_ap + v_delta_inv))::NUMERIC(14,2);

  SELECT
    COALESCE(SUM(CASE WHEN je.entry_date <= v_prior_end THEN (jel.debit - jel.credit) END), 0),
    COALESCE(SUM(jel.debit - jel.credit), 0)
  INTO v_cash_start, v_cash_end
  FROM reporting_private.closed_shift_journal_lines_v1 jel
  JOIN reporting_private.closed_shift_journal_entries_v1 je ON je.id = jel.journal_entry_id
  JOIN accounts a         ON a.id = jel.account_id
  WHERE je.status IN ('posted','locked')
    AND je.entry_date <= p_date_end
    AND a.cash_flow_section = 'none'
    AND je.reference_type IS DISTINCT FROM 'year_close'
    AND NOT (
      je.reference_type = 'sale_void'
      AND EXISTS (SELECT 1 FROM reporting_private.closed_shift_journal_entries_v1 jr JOIN refunds rf ON rf.id = jr.reference_id WHERE jr.reference_type = 'sale_refund' AND rf.order_id = je.reference_id)
    );

  v_net_change := (v_operating_total + v_investing_total + v_financing_total)::NUMERIC(14,2);

  RETURN jsonb_build_object(
    'operating', jsonb_build_object(
      'net_profit',           v_net_profit,
      'delta_ar',             v_delta_ar,
      'delta_ap',             v_delta_ap,
      'delta_inventory',      v_delta_inv,
      'non_cash_adjustments', v_other,
      'total',                v_operating_total
    ),
    'investing', jsonb_build_object('total', v_investing_total),
    'financing', jsonb_build_object('total', v_financing_total),
    'net_change_in_cash', v_net_change,
    'cash_start',         v_cash_start,
    'cash_end',           v_cash_end,
    'period', jsonb_build_object(
      'start', p_date_start,
      'end',   p_date_end
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_cash_flow_v6(date, date) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_cash_flow_v6(date, date) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_cash_flow_v6(date, date) IS
  'Cash flow (reports.financial.read). v6 (2026-12-04, audit des rapports lot B) : exclut la clôture annuelle (comme le P&L) et le doublon sale_void d''une commande remboursée (comme le P&L et le bilan).';

DROP FUNCTION public.get_cash_flow_v5(date, date);
