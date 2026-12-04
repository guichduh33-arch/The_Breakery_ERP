-- 20261204000015_expenses_by_category_v2_excludes_capitalized.sql
--
-- Audit des rapports, lot B (2026-12-04) — Operating Expenses et Cost &
-- Spend ne comptent plus les équipements immobilisés.
--
-- ADR-047 : une dépense d'équipement porte `expenses.asset_type`
-- (`equipment` ou `production_machine`). Elle n'est pas une charge : elle
-- devient une immobilisation, amortie ensuite. `get_expenses_by_category_v1`
-- l'additionnait pourtant aux charges d'exploitation.
--
-- v2 :
--   · les trois agrégats (résumé, par catégorie, par jour) excluent
--     `asset_type IS NOT NULL` ;
--   · le résumé ajoute `capitalized_total` et `capitalized_count` : le total
--     des dépenses immobilisées écartées, avec les mêmes filtres de période,
--     de catégorie et de statut. La page l'affiche en note.
--
-- Le corps part de `pg_get_functiondef(get_expenses_by_category_v1)` (dev,
-- 2026-12-04). Seuls le nom, ces trois filtres et le calcul du total
-- immobilisé changent.

CREATE OR REPLACE FUNCTION public.get_expenses_by_category_v2(p_date_start text, p_date_end text, p_category_id uuid DEFAULT NULL::uuid, p_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start       DATE;
  v_end         DATE;
  v_total       NUMERIC;
  v_count       INT;
  v_cap_total   NUMERIC;
  v_cap_count   INT;
  v_by_category JSONB;
  v_by_day      JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.financial.read') THEN
    RAISE EXCEPTION 'permission denied: reports.financial.read required'
      USING ERRCODE = '42501';
  END IF;

  v_start := p_date_start::DATE;
  v_end   := p_date_end::DATE;
  IF v_end < v_start THEN
    RAISE EXCEPTION 'invalid range: end before start' USING ERRCODE = 'P0001';
  END IF;
  IF v_end - v_start > 366 THEN
    v_start := v_end - 366;
  END IF;

  IF p_status IS NOT NULL
     AND p_status NOT IN ('draft','submitted','approved','rejected','paid') THEN
    RAISE EXCEPTION 'invalid status: %', p_status USING ERRCODE = 'P0001';
  END IF;

  SELECT
    COALESCE(SUM(e.amount) FILTER (WHERE e.asset_type IS NULL), 0),
    (COUNT(*) FILTER (WHERE e.asset_type IS NULL))::INT,
    COALESCE(SUM(e.amount) FILTER (WHERE e.asset_type IS NOT NULL), 0),
    (COUNT(*) FILTER (WHERE e.asset_type IS NOT NULL))::INT
  INTO v_total, v_count, v_cap_total, v_cap_count
  FROM expenses e
  WHERE e.deleted_at IS NULL
    AND e.expense_date BETWEEN v_start AND v_end
    AND (p_category_id IS NULL OR e.category_id = p_category_id)
    AND (
      (p_status IS NOT NULL AND e.status = p_status)
      OR (p_status IS NULL AND e.status NOT IN ('draft','rejected'))
    );

  SELECT COALESCE(jsonb_agg(row ORDER BY (row->>'total')::numeric DESC), '[]'::jsonb)
  INTO v_by_category
  FROM (
    SELECT jsonb_build_object(
      'category_id', ec.id,
      'code',        ec.code,
      'name',        ec.name,
      'total',       g.total,
      'count',       g.cnt,
      'share_pct',   CASE WHEN v_total > 0 THEN ROUND(g.total / v_total * 100, 2) ELSE 0 END
    ) AS row
    FROM (
      SELECT e.category_id, SUM(e.amount) AS total, COUNT(*) AS cnt
      FROM expenses e
      WHERE e.deleted_at IS NULL
        AND e.asset_type IS NULL
        AND e.expense_date BETWEEN v_start AND v_end
        AND (p_category_id IS NULL OR e.category_id = p_category_id)
        AND (
          (p_status IS NOT NULL AND e.status = p_status)
          OR (p_status IS NULL AND e.status NOT IN ('draft','rejected'))
        )
      GROUP BY e.category_id
    ) g
    JOIN expense_categories ec ON ec.id = g.category_id
  ) sub;

  SELECT COALESCE(jsonb_agg(row ORDER BY (row->>'date')), '[]'::jsonb)
  INTO v_by_day
  FROM (
    SELECT jsonb_build_object('date', d.day::TEXT, 'total', d.total) AS row
    FROM (
      SELECT e.expense_date AS day, SUM(e.amount) AS total
      FROM expenses e
      WHERE e.deleted_at IS NULL
        AND e.asset_type IS NULL
        AND e.expense_date BETWEEN v_start AND v_end
        AND (p_category_id IS NULL OR e.category_id = p_category_id)
        AND (
          (p_status IS NOT NULL AND e.status = p_status)
          OR (p_status IS NULL AND e.status NOT IN ('draft','rejected'))
        )
      GROUP BY e.expense_date
    ) d
  ) sub;

  RETURN jsonb_build_object(
    'period', jsonb_build_object('start', v_start, 'end', v_end),
    'summary', jsonb_build_object(
      'total', v_total,
      'count', v_count,
      'avg',   CASE WHEN v_count > 0 THEN ROUND(v_total / v_count, 2) ELSE 0 END,
      'capitalized_total', v_cap_total,
      'capitalized_count', v_cap_count
    ),
    'by_category', v_by_category,
    'by_day',      v_by_day
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_expenses_by_category_v2(text, text, uuid, text) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_expenses_by_category_v2(text, text, uuid, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_expenses_by_category_v2(text, text, uuid, text) IS
  'Operating expenses by category (reports.financial.read). v2 (2026-12-04, audit des rapports lot B) : exclut les dépenses immobilisées (asset_type, ADR-047) et les totalise à part.';

DROP FUNCTION public.get_expenses_by_category_v1(text, text, uuid, text);
