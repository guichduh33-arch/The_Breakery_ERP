-- Report analytical COGS from the selected components, not the unsold combo parent.
-- Current-cost estimates for historical lines; missing components/costs remain explicit.
-- No inventory movement, product cost or journal entry is changed.
CREATE OR REPLACE FUNCTION reporting_private.sale_product_cost_v1(p_id text, p_modifiers jsonb)
RETURNS numeric
LANGUAGE sql STABLE
SET search_path TO public, pg_temp
AS $$
  SELECT CASE
    WHEN p.cost_price > 0 THEN p.cost_price
    WHEN p.sku = 'OTD-001-PARENT' THEN (
      SELECT CASE WHEN count(DISTINCT child.id) = 1 AND min(child.cost_price) > 0
                  THEN min(child.cost_price) END
      FROM products child
      JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p_modifiers)='array'
             THEN p_modifiers ELSE '[]'::jsonb END) m
        ON lower(m->>'group_name') = 'fruit'
        AND lower(trim(m->>'option_label')) = lower(trim(child.variant_label))
      WHERE child.parent_product_id = p.id
    )
  END
  FROM products p WHERE p.id = CASE WHEN p_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN p_id::uuid END;
$$;
REVOKE ALL ON FUNCTION reporting_private.sale_product_cost_v1(text,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION reporting_private.sale_line_cost_v1(
 p_id uuid, p_qty numeric, p_components jsonb, p_modifiers jsonb, p_extras jsonb)
RETURNS TABLE (known_cost numeric, no_cost boolean)
LANGUAGE plpgsql STABLE
SET search_path TO public, pg_temp
AS $$
DECLARE
  v_type text;
  v_element jsonb;
  v_amount numeric;
  v_unit_cost numeric;
BEGIN
  SELECT product_type INTO v_type FROM products WHERE id = p_id;
  known_cost := 0;
  no_cost := false;
  IF v_type IS DISTINCT FROM 'combo' THEN
    v_unit_cost := reporting_private.sale_product_cost_v1(p_id::text,p_modifiers);
    known_cost := COALESCE(v_unit_cost,0) * p_qty;
    no_cost := v_unit_cost IS NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF jsonb_typeof(p_components) IS DISTINCT FROM 'array'
     OR jsonb_array_length(CASE WHEN jsonb_typeof(p_components)='array' THEN p_components ELSE '[]'::jsonb END)=0 THEN
    no_cost := true;
  ELSE
    FOR v_element IN SELECT value FROM jsonb_array_elements(p_components) LOOP
      IF (CASE WHEN jsonb_typeof(v_element->'quantity')='number' THEN (v_element->>'quantity')::numeric <= 0 ELSE true END) THEN
        no_cost := true;
        CONTINUE;
      END IF;
      v_amount := (v_element->>'quantity')::numeric;
      v_unit_cost := reporting_private.sale_product_cost_v1(v_element->>'product_id',v_element->'modifiers');
      IF v_unit_cost IS NULL THEN
        no_cost := true;
      ELSE
        known_cost := known_cost + p_qty*v_amount*v_unit_cost;
      END IF;
    END LOOP;
  END IF;
  -- The server stores modifier quantities for the ENTIRE line in base units.
  -- Do not multiply again by the number of combos.
  IF jsonb_typeof(p_extras)='array' THEN
    FOR v_element IN SELECT value FROM jsonb_array_elements(p_extras) LOOP
      IF (CASE WHEN jsonb_typeof(v_element->'qty_base')='number' THEN (v_element->>'qty_base')::numeric <= 0 ELSE true END) THEN
        no_cost := true;
        CONTINUE;
      END IF;
      v_unit_cost := reporting_private.sale_product_cost_v1(v_element->>'product_id',NULL);
      IF v_unit_cost IS NULL THEN
        no_cost := true;
      ELSE
        known_cost := known_cost + (v_element->>'qty_base')::numeric*v_unit_cost;
      END IF;
    END LOOP;
  END IF;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION reporting_private.sale_line_cost_v1(uuid,numeric,jsonb,jsonb,jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_gross_margin_by_product_v7(p_start_date text, p_end_date text, p_category_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start    DATE;
  v_end      DATE;
  v_tz       TEXT;
  v_summary  JSONB;
  v_by_prod  JSONB;
  v_by_cat   JSONB;
BEGIN
  PERFORM public.assert_statements_visible_v1();

  PERFORM public.assert_business_days_visible_v2(p_start_date::date,p_end_date::date);
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.financial.read') THEN
    RAISE EXCEPTION 'permission denied: reports.financial.read required'
      USING ERRCODE = '42501';
  END IF;

  v_start := p_start_date::DATE;
  v_end   := p_end_date::DATE;
  IF v_end < v_start THEN
    RAISE EXCEPTION 'invalid range: end before start' USING ERRCODE = 'P0001';
  END IF;
  -- clamp pattern S30/S40 : 366 jours max
  IF v_end - v_start > 366 THEN
    v_start := v_end - 366;
  END IF;

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;

  WITH valid_lines AS (
    SELECT
      oi.product_id,
      p.name                              AS product_name,
      COALESCE(p.category_id, '00000000-0000-0000-0000-000000000000'::uuid) AS category_id,
      COALESCE(c.name, 'Uncategorized')   AS category_name,
      oi.quantity                         AS qty,
      oi.line_total                       AS revenue,
      lc.known_cost::NUMERIC(14,2) AS cogs,
      lc.no_cost
    FROM reporting_private.closed_order_items_v1 oi
    JOIN reporting_private.recognized_sales_v2 o    ON o.id = oi.order_id
    JOIN products p  ON p.id = oi.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    CROSS JOIN LATERAL reporting_private.sale_line_cost_v1(oi.product_id,oi.quantity,oi.combo_components,oi.modifiers,oi.modifier_ingredients_deducted) lc
    WHERE TRUE
      AND o.voided_at IS NULL
      AND oi.is_cancelled = false
      AND o.recognized_at IS NOT NULL
      AND ((o.recognized_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
      AND (p_category_id IS NULL OR p.category_id = p_category_id)
  ),
  by_product AS (
    SELECT
      product_id,
      MAX(product_name)   AS name,
      MAX(category_name)  AS category_name,
      SUM(qty)            AS qty,
      SUM(revenue)::NUMERIC(14,2) AS revenue,
      SUM(cogs)::NUMERIC(14,2)    AS cogs,
      COUNT(*) FILTER (WHERE no_cost) AS incomplete_cost_lines
    FROM valid_lines
    GROUP BY product_id
  ),
  by_category AS (
    SELECT
      category_id,
      MAX(category_name)  AS category_name,
      SUM(qty)            AS qty,
      SUM(revenue)::NUMERIC(14,2) AS revenue,
      SUM(cogs)::NUMERIC(14,2)    AS cogs,
      COUNT(*) FILTER (WHERE no_cost) AS incomplete_cost_lines
    FROM valid_lines
    GROUP BY category_id
  )
  SELECT
    jsonb_build_object(
      'revenue',    COALESCE((SELECT SUM(revenue) FROM valid_lines), 0),
      'cogs',       COALESCE((SELECT SUM(cogs)    FROM valid_lines), 0),
      'incomplete_cost_lines', (SELECT COUNT(*) FILTER (WHERE no_cost) FROM valid_lines),
      'margin',     COALESCE((SELECT SUM(revenue) - SUM(cogs) FROM valid_lines), 0),
      'margin_pct', CASE WHEN COALESCE((SELECT SUM(revenue) FROM valid_lines), 0) = 0 THEN 0
                         ELSE ROUND(
                           ((SELECT SUM(revenue) - SUM(cogs) FROM valid_lines)
                             / (SELECT SUM(revenue) FROM valid_lines)) * 100, 2)
                    END
    ),
    (SELECT COALESCE(jsonb_agg(
       jsonb_build_object(
         'product_id',  bp.product_id,
         'name',        bp.name,
         'category_name', bp.category_name,
         'qty',         bp.qty,
         'revenue',     bp.revenue,
         'cogs',        bp.cogs,
         'incomplete_cost_lines', bp.incomplete_cost_lines,
         'margin',      bp.revenue - bp.cogs,
         'margin_pct',  CASE WHEN bp.revenue = 0 THEN 0
                              ELSE ROUND(((bp.revenue - bp.cogs) / bp.revenue) * 100, 2)
                         END
       ) ORDER BY (bp.revenue - bp.cogs) DESC
     ), '[]'::jsonb)
     FROM by_product bp),
    (SELECT COALESCE(jsonb_agg(
       jsonb_build_object(
         'category_id',   bc.category_id,
         'category_name', bc.category_name,
         'qty',           bc.qty,
         'revenue',       bc.revenue,
         'cogs',          bc.cogs,
         'incomplete_cost_lines', bc.incomplete_cost_lines,
         'margin',        bc.revenue - bc.cogs,
         'margin_pct',    CASE WHEN bc.revenue = 0 THEN 0
                                ELSE ROUND(((bc.revenue - bc.cogs) / bc.revenue) * 100, 2)
                           END
       ) ORDER BY (bc.revenue - bc.cogs) DESC
     ), '[]'::jsonb)
     FROM by_category bc)
  INTO v_summary, v_by_prod, v_by_cat;

  RETURN jsonb_build_object(
    'period',      jsonb_build_object('start', v_start, 'end', v_end),
    'summary',     v_summary,
    'by_product',  v_by_prod,
    'by_category', v_by_cat
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_pos_margin_v5(p_start_date date, p_end_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tz          TEXT;
  v_start       date;
  v_end         date;
  v_summary     JSONB;
  v_by_product  JSONB;
  v_by_category JSONB;
BEGIN
  PERFORM public.assert_business_days_visible_v2(p_start_date::date,p_end_date::date);
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.financial.read') THEN
    RAISE EXCEPTION 'permission denied: reports.financial.read required' USING ERRCODE = '42501';
  END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL THEN
    RAISE EXCEPTION 'start and end dates are required' USING ERRCODE = 'P0001';
  END IF;
  IF p_start_date > p_end_date THEN
    RAISE EXCEPTION 'invalid_date_range' USING ERRCODE = 'P0001';
  END IF;
  v_start := p_start_date;
  v_end   := p_end_date;
  IF v_end - v_start > 366 THEN
    v_start := v_end - 366;  -- clamp pattern S30/S40
  END IF;

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;

  WITH scoped AS (
    SELECT o.id, o.total
    FROM reporting_private.recognized_sales_v2 o
    WHERE TRUE
      AND o.order_type <> 'b2b'
      AND o.is_historical_import = false
      AND NOT EXISTS (
        SELECT 1 FROM reporting_private.closed_order_items_v1 oi
        JOIN products p ON p.id = oi.product_id
        WHERE oi.order_id = o.id AND p.is_test = true
      )
      AND ((COALESCE(o.recognized_at, o.created_at) AT TIME ZONE v_tz))::date
          BETWEEN v_start AND v_end
  ),
  lines AS (
    SELECT
      oi.product_id,
      p.name                              AS product_name,
      c.id                                AS category_id,
      COALESCE(c.name, '(uncategorized)') AS category_name,
      oi.quantity                         AS qty,
      CASE WHEN oi.is_promo_gift THEN 0 ELSE oi.line_total END AS revenue_ht,
      lc.known_cost::numeric(14,2) AS cogs,
      lc.no_cost
    FROM reporting_private.closed_order_items_v1 oi
    JOIN scoped   s ON s.id = oi.order_id
    JOIN products p ON p.id = oi.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    CROSS JOIN LATERAL reporting_private.sale_line_cost_v1(oi.product_id,oi.quantity,oi.combo_components,oi.modifiers,oi.modifier_ingredients_deducted) lc
    WHERE oi.is_cancelled = false
  ),
  prod AS (
    SELECT product_id, product_name, category_name,
           SUM(qty) AS qty, SUM(revenue_ht) AS rev, SUM(cogs) AS cogs, COUNT(*) FILTER (WHERE no_cost) AS incomplete_cost_lines
    FROM lines GROUP BY product_id, product_name, category_name
  ),
  cat AS (
    SELECT category_id, category_name,
           SUM(qty) AS qty, SUM(revenue_ht) AS rev, SUM(cogs) AS cogs, COUNT(*) FILTER (WHERE no_cost) AS incomplete_cost_lines
    FROM lines GROUP BY category_id, category_name
  ),
  tot AS (SELECT COALESCE(SUM(total), 0) AS ttc, COUNT(*) AS n FROM scoped),
  ltot AS (
    SELECT COALESCE(SUM(revenue_ht), 0) AS rev,
           COALESCE(SUM(cogs), 0)       AS cogs,
           COUNT(DISTINCT product_id) FILTER (WHERE no_cost) AS no_cost_products,
           COUNT(*) FILTER (WHERE no_cost) AS incomplete_cost_lines
    FROM lines
  )
  SELECT
    jsonb_build_object(
      'revenue_ttc',  (SELECT ttc FROM tot),
      'revenue_ht',   (SELECT rev FROM ltot),
      'cogs',         (SELECT cogs FROM ltot),
      'gross_margin', (SELECT rev - cogs FROM ltot),
      'margin_pct',   (SELECT COALESCE(ROUND(100 * (rev - cogs) / NULLIF(rev, 0), 2), 0) FROM ltot),
      'orders',       (SELECT n FROM tot),
      'products_without_cost', (SELECT no_cost_products FROM ltot),
      'incomplete_cost_lines', (SELECT incomplete_cost_lines FROM ltot)
    ),
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'product_id',    g.product_id,
        'product_name',  g.product_name,
        'category_name', g.category_name,
        'qty',           g.qty,
        'revenue_ht',    g.rev,
        'cogs',          g.cogs,
        'incomplete_cost_lines', g.incomplete_cost_lines,
        'margin',        g.rev - g.cogs,
        'margin_pct',    COALESCE(ROUND(100 * (g.rev - g.cogs) / NULLIF(g.rev, 0), 2), 0)
      ) ORDER BY g.rev DESC) FROM prod g), '[]'::jsonb),
    COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'category_id',   g.category_id,
        'category_name', g.category_name,
        'qty',           g.qty,
        'revenue_ht',    g.rev,
        'cogs',          g.cogs,
        'incomplete_cost_lines', g.incomplete_cost_lines,
        'margin',        g.rev - g.cogs,
        'margin_pct',    COALESCE(ROUND(100 * (g.rev - g.cogs) / NULLIF(g.rev, 0), 2), 0)
      ) ORDER BY g.rev DESC) FROM cat g), '[]'::jsonb)
  INTO v_summary, v_by_product, v_by_category;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'start_date',   v_start,
    'end_date',     v_end,
    'timezone',     v_tz,
    'summary',      v_summary,
    'by_product',   v_by_product,
    'by_category',  v_by_category
  );
END;
$function$
;

-- Keep legacy RPCs available during rollout to older terminals. New clients use the bumped RPCs.
REVOKE ALL ON FUNCTION public.get_gross_margin_by_product_v7(text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_gross_margin_by_product_v7(text,text,uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_pos_margin_v5(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pos_margin_v5(date,date) TO authenticated, service_role;
