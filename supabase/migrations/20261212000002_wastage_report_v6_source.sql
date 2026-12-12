-- ADR-069 — le rapport de pertes distingue les pertes automatiques des pertes
-- saisies par le personnel.
--
-- Famille `get_wastage_report` (v6). Corps repris du corps LIVE de la v5
-- (pg_get_functiondef, md5 identique en dev et en prod V3 le 2026-12-12).
-- Changements :
--   * chaque perte de stock (`stock_movements`, type `waste`) est rattachée à
--     sa déclaration quand elle en vient (`reference_type = 'stock_declaration'`) ;
--   * `summary` ajoute `total_automatic_waste_qty` / `total_automatic_waste_value`
--     (déclarations de source autre que `staff`) ;
--   * chaque ligne de détail porte `source` : la source de la déclaration, ou
--     NULL quand la perte ne vient pas d'une déclaration (annulation de
--     commande, péremption de lot).
-- Le reste est inchangé. La v5 est supprimée : seul le back-office l'appelle.

DO $guard$
BEGIN
  IF md5(pg_get_functiondef('public.get_wastage_report_v5(text,text)'::regprocedure))
     <> '06a5e20f141cf52748965d68f741a9cf' THEN
    RAISE EXCEPTION 'adr069: get_wastage_report_v5 live body drifted';
  END IF;
END
$guard$;

CREATE FUNCTION public.get_wastage_report_v6(p_date_start text, p_date_end text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_id  UUID := auth.uid();
  v_tz         TEXT;
  v_start      TIMESTAMPTZ;
  v_end        TIMESTAMPTZ;
  v_summary    JSONB;
  v_by_product JSONB;
  v_by_reason  JSONB;
  v_lines      JSONB;
  v_line_cap   CONSTANT INT := 500;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_business_days_visible_v2(p_date_start::date,p_date_end::date);

  IF NOT has_permission(v_caller_id, 'reports.inventory.read') THEN
    RAISE EXCEPTION 'Permission denied: reports.inventory.read' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;

  v_start := (p_date_start::date + TIME '00:00')     AT TIME ZONE v_tz;
  v_end   := ((p_date_end::date + 1) + TIME '00:00') AT TIME ZONE v_tz;

  WITH waste_rows AS (
    SELECT
      'manual_waste'::text AS type,
      ABS(sm.quantity) AS qty,
      ABS(sm.quantity) * COALESCE(sm.unit_cost, p.cost_price, 0) AS value,
      COALESCE(sd.source <> 'staff', false) AS automatic
    FROM stock_movements sm
    JOIN products p ON p.id = sm.product_id
    LEFT JOIN stock_declarations sd
      ON sm.reference_type = 'stock_declaration' AND sd.id = sm.reference_id
    WHERE sm.movement_type = 'waste'
      AND sm.created_at >= v_start AND sm.created_at < v_end
  ),
  spoilage_rows AS (
    SELECT
      'spoilage'::text AS type,
      sl.quantity      AS qty,
      sl.quantity * COALESCE(p.cost_price, 0) AS value,
      false AS automatic
    FROM stock_lots sl
    JOIN products p ON p.id = sl.product_id
    WHERE sl.status = 'expired'
      AND sl.expires_at >= v_start AND sl.expires_at < v_end
  ),
  all_rows AS (SELECT * FROM waste_rows UNION ALL SELECT * FROM spoilage_rows)
  SELECT jsonb_build_object(
    'total_manual_waste_qty',      COALESCE(SUM(qty)   FILTER (WHERE type = 'manual_waste'), 0),
    'total_manual_waste_value',    COALESCE(SUM(value) FILTER (WHERE type = 'manual_waste'), 0),
    'total_automatic_waste_qty',   COALESCE(SUM(qty)   FILTER (WHERE automatic), 0),
    'total_automatic_waste_value', COALESCE(SUM(value) FILTER (WHERE automatic), 0),
    'total_spoilage_qty',          COALESCE(SUM(qty)   FILTER (WHERE type = 'spoilage'), 0),
    'total_spoilage_value',        COALESCE(SUM(value) FILTER (WHERE type = 'spoilage'), 0),
    'total_qty',                   COALESCE(SUM(qty), 0),
    'total_value',                 COALESCE(SUM(value), 0),
    'line_count',                  COUNT(*)
  )
  INTO v_summary
  FROM all_rows;

  WITH waste_rows AS (
    SELECT sm.product_id,
      ABS(sm.quantity) AS qty,
      ABS(sm.quantity) * COALESCE(sm.unit_cost, p.cost_price, 0) AS value,
      'manual_waste'::text AS type
    FROM stock_movements sm
    JOIN products p ON p.id = sm.product_id
    WHERE sm.movement_type = 'waste'
      AND sm.created_at >= v_start AND sm.created_at < v_end
  ),
  spoilage_rows AS (
    SELECT sl.product_id,
      sl.quantity AS qty,
      sl.quantity * COALESCE(p.cost_price, 0) AS value,
      'spoilage'::text AS type
    FROM stock_lots sl
    JOIN products p ON p.id = sl.product_id
    WHERE sl.status = 'expired'
      AND sl.expires_at >= v_start AND sl.expires_at < v_end
  ),
  all_rows AS (SELECT * FROM waste_rows UNION ALL SELECT * FROM spoilage_rows)
  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY (row_to_json(t)->>'total_value')::numeric DESC), '[]'::jsonb)
  INTO v_by_product
  FROM (
    SELECT
      ar.product_id,
      (SELECT p.name FROM products p WHERE p.id = ar.product_id) AS product_name,
      COALESCE(SUM(ar.qty)   FILTER (WHERE ar.type = 'manual_waste'), 0) AS manual_waste_qty,
      COALESCE(SUM(ar.value) FILTER (WHERE ar.type = 'manual_waste'), 0) AS manual_waste_value,
      COALESCE(SUM(ar.qty)   FILTER (WHERE ar.type = 'spoilage'), 0)     AS spoilage_qty,
      COALESCE(SUM(ar.value) FILTER (WHERE ar.type = 'spoilage'), 0)     AS spoilage_value,
      SUM(ar.qty)   AS total_qty,
      SUM(ar.value) AS total_value
    FROM all_rows ar
    GROUP BY ar.product_id
  ) t;

  -- Lot C (2026-12-05) : ventilation par motif sur TOUTE la période.
  WITH reason_rows AS (
    SELECT
      NULLIF(btrim(sm.reason), '') AS reason,
      ABS(sm.quantity) AS qty,
      ABS(sm.quantity) * COALESCE(sm.unit_cost, p.cost_price, 0) AS value
    FROM stock_movements sm
    JOIN products p ON p.id = sm.product_id
    WHERE sm.movement_type = 'waste'
      AND sm.created_at >= v_start AND sm.created_at < v_end
    UNION ALL
    SELECT
      'expired'::text AS reason,
      sl.quantity AS qty,
      sl.quantity * COALESCE(p.cost_price, 0) AS value
    FROM stock_lots sl
    JOIN products p ON p.id = sl.product_id
    WHERE sl.status = 'expired'
      AND sl.expires_at >= v_start AND sl.expires_at < v_end
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'reason', g.reason,
    'qty',    g.qty,
    'value',  g.value,
    'count',  g.n
  ) ORDER BY g.value DESC, g.reason NULLS LAST), '[]'::jsonb)
  INTO v_by_reason
  FROM (
    SELECT MIN(rr.reason) AS reason,
           SUM(rr.qty)    AS qty,
           SUM(rr.value)  AS value,
           COUNT(*)::int  AS n
    FROM reason_rows rr
    GROUP BY lower(rr.reason)
  ) g;

  WITH waste_lines AS (
    SELECT
      sm.id::text        AS id,
      sm.product_id,
      p.name             AS product_name,
      'manual_waste'::text AS type,
      ABS(sm.quantity)   AS qty,
      ABS(sm.quantity) * COALESCE(sm.unit_cost, p.cost_price, 0) AS value,
      sm.lot_id::text    AS lot_id,
      NULL::text         AS lot_batch_number,
      sm.reason          AS reason,
      sm.created_by      AS created_by,
      sm.created_at      AS created_at,
      sd.source          AS source
    FROM stock_movements sm
    JOIN products p ON p.id = sm.product_id
    LEFT JOIN stock_declarations sd
      ON sm.reference_type = 'stock_declaration' AND sd.id = sm.reference_id
    WHERE sm.movement_type = 'waste'
      AND sm.created_at >= v_start AND sm.created_at < v_end
  ),
  spoilage_lines AS (
    SELECT
      sl.id::text        AS id,
      sl.product_id,
      p.name             AS product_name,
      'spoilage'::text   AS type,
      sl.quantity        AS qty,
      sl.quantity * COALESCE(p.cost_price, 0) AS value,
      sl.id::text        AS lot_id,
      sl.batch_number    AS lot_batch_number,
      'expired'::text    AS reason,
      NULL::uuid         AS created_by,
      sl.expires_at      AS created_at,
      NULL::public.stock_declaration_source AS source
    FROM stock_lots sl
    JOIN products p ON p.id = sl.product_id
    WHERE sl.status = 'expired'
      AND sl.expires_at >= v_start AND sl.expires_at < v_end
  ),
  all_lines AS (SELECT * FROM waste_lines UNION ALL SELECT * FROM spoilage_lines)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id',               al.id,
    'product_id',       al.product_id,
    'product_name',     al.product_name,
    'type',             al.type,
    'qty',              al.qty,
    'value',            al.value,
    'lot_id',           al.lot_id,
    'lot_batch_number', al.lot_batch_number,
    'reason',           al.reason,
    'source',           al.source,
    'created_by_name',  up.full_name,
    'created_at',       al.created_at
  ) ORDER BY al.created_at DESC), '[]'::jsonb)
  INTO v_lines
  FROM (SELECT * FROM all_lines ORDER BY created_at DESC LIMIT v_line_cap) al
  LEFT JOIN user_profiles up ON up.id = al.created_by;

  RETURN jsonb_build_object(
    'period',     jsonb_build_object('start', p_date_start, 'end', p_date_end),
    'summary',    v_summary,
    'by_product', v_by_product,
    'by_reason',  v_by_reason,
    'lines',      v_lines,
    'truncated',  COALESCE((v_summary->>'line_count')::int, 0) > v_line_cap
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_wastage_report_v6(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_wastage_report_v6(text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_wastage_report_v6(text, text) TO authenticated, service_role;

DROP FUNCTION public.get_wastage_report_v5(text, text);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
