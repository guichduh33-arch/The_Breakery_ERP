-- 20261204000014_supplier_payments_v2_partial_receipts.sql
--
-- Audit des rapports, lot B (2026-12-04) — Payables : les bons partiellement
-- reçus entrent dans l'encours fournisseurs.
--
-- `get_supplier_payments_v1` ne comptait un bon que s'il était au statut
-- « received ». Un bon « partial » a pourtant déjà été livré en partie : à
-- chaque réception, l'écriture du bon de réception crédite 2141 (Accounts
-- Payable) du montant `goods_receipt_notes.total`. Cette dette existait au
-- grand livre mais pas dans le rapport.
--
-- v2 :
--   · un bon « received » garde la règle de la v1 : montant dû =
--     `total_amount` ;
--   · un bon « partial » compte pour la somme des réceptions non annulées
--     (`goods_receipt_notes.total`, `cancelled_at IS NULL`) ;
--   · dans les deux cas, l'encours = montant dû − Σ purchase_payments, retenu
--     seulement s'il est > 0 ;
--   · l'âge d'un bon « partial » part de sa première réception non annulée
--     (`received_date` du bon n'est posée qu'à la réception complète) ;
--   · chaque ligne de `open_pos` porte son `status`.
-- Les autres blocs (paiements, comparaison, délai de règlement) sont
-- inchangés.
--
-- La règle S3-07 de la fiche fournisseur
-- (`apps/backoffice/src/features/suppliers/utils/supplierOutstanding.ts`)
-- suit la même règle dans le même lot.
--
-- Le corps part de `pg_get_functiondef(get_supplier_payments_v1)` (dev,
-- 2026-12-04). Seuls le nom, la CTE `open_po` et le champ `status` de
-- `open_pos` changent.

CREATE OR REPLACE FUNCTION public.get_supplier_payments_v2(p_start_date date, p_end_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tz         text;
  v_start      date;
  v_end        date;
  v_prev_start date;
  v_prev_end   date;
  v_today      date;
  v_result     jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.financial.read') THEN
    RAISE EXCEPTION 'permission denied: reports.financial.read required' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL THEN
    RAISE EXCEPTION 'start and end dates are required' USING ERRCODE = 'P0001';
  END IF;
  IF p_end_date < p_start_date THEN
    RAISE EXCEPTION 'invalid_date_range' USING ERRCODE = 'P0001';
  END IF;

  v_end        := p_end_date;
  v_start      := GREATEST(p_start_date, p_end_date - 366);
  v_prev_end   := v_start - 1;
  v_prev_start := v_prev_end - (v_end - v_start);

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;
  v_today := (now() AT TIME ZONE v_tz)::date;

  WITH pay AS (
    SELECT
      pp.id, pp.amount, pp.method, pp.reference,
      ((pp.paid_at AT TIME ZONE v_tz))::date AS bd,
      po.id AS po_id, po.po_number, po.received_date,
      s.id  AS supplier_id, s.name AS supplier_name
    FROM purchase_payments pp
    JOIN purchase_orders po ON po.id = pp.purchase_order_id
    JOIN suppliers       s  ON s.id  = po.supplier_id
    WHERE ((pp.paid_at AT TIME ZONE v_tz))::date BETWEEN v_prev_start AND v_end
  ),
  cur  AS (SELECT * FROM pay WHERE bd BETWEEN v_start AND v_end),
  prev AS (SELECT * FROM pay WHERE bd <  v_start),
  grn AS (
    SELECT g.po_id, SUM(g.total) AS received_total, MIN(g.received_date) AS first_received
    FROM goods_receipt_notes g
    WHERE g.cancelled_at IS NULL
    GROUP BY g.po_id
  ),
  open_po AS (
    SELECT
      po.id, po.po_number, po.status,
      CASE WHEN po.status = 'received' THEN po.total_amount
           ELSE COALESCE(grn.received_total, 0) END    AS total_amount,
      CASE WHEN po.status = 'received' THEN po.received_date
           ELSE grn.first_received END                 AS received_date,
      s.id AS supplier_id, s.name AS supplier_name,
      COALESCE((SELECT SUM(pp.amount) FROM purchase_payments pp
                 WHERE pp.purchase_order_id = po.id), 0) AS settled,
      GREATEST(v_today - CASE WHEN po.status = 'received' THEN po.received_date
                              ELSE grn.first_received END, 0) AS age_days
    FROM purchase_orders po
    JOIN suppliers s ON s.id = po.supplier_id
    LEFT JOIN grn ON grn.po_id = po.id
    WHERE po.status IN ('received', 'partial')
      AND po.deleted_at IS NULL
      AND po.is_historical_import = false
  ),
  open_bal AS (
    SELECT *, total_amount - settled AS outstanding
    FROM open_po
    WHERE total_amount - settled > 0
  ),
  settle AS (
    SELECT CASE WHEN SUM(c.amount) > 0 AND COUNT(*) FILTER (WHERE c.received_date IS NOT NULL) > 0 THEN
      ROUND(SUM(c.amount * (c.bd - c.received_date))
              FILTER (WHERE c.received_date IS NOT NULL)::numeric
            / NULLIF(SUM(c.amount) FILTER (WHERE c.received_date IS NOT NULL), 0), 1)
    END AS days
    FROM cur c
  )
  SELECT jsonb_build_object(
    'period',       jsonb_build_object('start', v_start, 'end', v_end),
    'period_prev',  jsonb_build_object('start', v_prev_start, 'end', v_prev_end),
    'timezone',     v_tz,
    'as_of',        v_today,
    'generated_at', now(),
    'summary', jsonb_build_object(
      'paid_total',          COALESCE((SELECT SUM(amount) FROM cur), 0),
      'paid_total_prev',     COALESCE((SELECT SUM(amount) FROM prev), 0),
      'payments_count',      (SELECT COUNT(*) FROM cur),
      'outstanding_total',   COALESCE((SELECT SUM(outstanding) FROM open_bal), 0),
      'open_po_count',       (SELECT COUNT(*) FROM open_bal),
      'supplier_count',      (SELECT COUNT(DISTINCT supplier_id) FROM open_bal),
      'oldest_open_days',    COALESCE((SELECT MAX(age_days) FROM open_bal), 0),
      'avg_settlement_days', (SELECT days FROM settle)
    ),
    'by_day', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'date', d.bd, 'amount', d.amount, 'count', d.n
      ) ORDER BY d.bd ASC)
      FROM (
        SELECT bd, SUM(amount) AS amount, COUNT(*) AS n
        FROM cur GROUP BY bd
      ) d
    ), '[]'::jsonb),
    'by_supplier_outstanding', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'supplier_id',  bs.supplier_id,
        'supplier_name', bs.supplier_name,
        'outstanding',  bs.outstanding,
        'po_count',     bs.po_count,
        'oldest_days',  bs.oldest_days
      ) ORDER BY bs.outstanding DESC)
      FROM (
        SELECT supplier_id, supplier_name,
               SUM(outstanding) AS outstanding,
               COUNT(*)         AS po_count,
               MAX(age_days)    AS oldest_days
        FROM open_bal
        GROUP BY supplier_id, supplier_name
      ) bs
    ), '[]'::jsonb),
    'open_pos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'po_id',         ob.id,
        'po_number',     ob.po_number,
        'status',        ob.status,
        'supplier_id',   ob.supplier_id,
        'supplier_name', ob.supplier_name,
        'received_on',   ob.received_date,
        'total',         ob.total_amount,
        'settled',       ob.settled,
        'outstanding',   ob.outstanding,
        'age_days',      ob.age_days
      ) ORDER BY ob.age_days DESC, ob.outstanding DESC)
      FROM open_bal ob
    ), '[]'::jsonb),
    'payments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'payment_id',    c.id,
        'po_id',         c.po_id,
        'po_number',     c.po_number,
        'supplier_name', c.supplier_name,
        'amount',        c.amount,
        'method',        c.method,
        'reference',     c.reference,
        'paid_on',       c.bd
      ) ORDER BY c.bd DESC, c.amount DESC)
      FROM cur c
    ), '[]'::jsonb)
  )
  INTO v_result;

  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_supplier_payments_v2(date, date) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_supplier_payments_v2(date, date) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_supplier_payments_v2(date, date) IS
  'Payables (reports.financial.read). v2 (2026-12-04, audit des rapports lot B) : un bon partiellement reçu compte pour la somme de ses réceptions non annulées.';

DROP FUNCTION public.get_supplier_payments_v1(date, date);
