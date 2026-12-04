-- Audit des rapports, lot A (2026-12-04) : une annulation complète ne compte
-- plus deux fois dans la performance des employés.
--
-- Défaut de la v3 : `void_order` pose `orders.voided_at` ET insère une ligne
-- `refunds` portant `is_full_void = true`. La v3 comptait la première dans
-- `voids` et la seconde dans `refunds_agg` : le même argent rendu apparaissait
-- dans les deux tuiles et dans les deux colonnes de l'employé.
--
-- Correctif : `refunds_agg` exclut `is_full_void`, comme le font déjà
-- `get_daily_sales_v5` (« net » = brut − remboursements partiels) et le
-- rapport Refunds & Voids (une ligne `is_full_void` y EST une annulation).
-- Aucun autre changement.
--
-- Corps repris de pg_get_functiondef sur V3 DEV le 2026-12-04. Seul appelant :
-- le crochet `useStaffPerformance` du back-office, basculé dans le même lot.
CREATE OR REPLACE FUNCTION public.get_staff_performance_v4(p_date_start text, p_date_end text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start    DATE;
  v_end      DATE;
  v_tz       TEXT;
  v_by_staff JSONB;
BEGIN
  PERFORM public.assert_business_days_visible_v2(p_date_start::date,p_date_end::date);
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.sales.read') THEN
    RAISE EXCEPTION 'permission denied: reports.sales.read required'
      USING ERRCODE = '42501';
  END IF;

  v_start := p_date_start::DATE;
  v_end   := p_date_end::DATE;
  IF v_end < v_start THEN
    RAISE EXCEPTION 'invalid range: end before start' USING ERRCODE = 'P0001';
  END IF;
  -- clamp pattern S30 : 366 jours max
  IF v_end - v_start > 366 THEN
    v_start := v_end - 366;
  END IF;

  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;

  WITH served AS (
    SELECT o.served_by                   AS staff_id,
           COUNT(*)::INT                 AS orders_served,
           SUM(o.total)::NUMERIC(14,2)   AS revenue
      FROM reporting_private.recognized_sales_v2 o
     WHERE TRUE
       AND o.voided_at IS NULL
       AND o.recognized_at IS NOT NULL
       AND ((o.recognized_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
       AND o.served_by IS NOT NULL
     GROUP BY o.served_by
  ),
  items AS (
    SELECT o.served_by AS staff_id,
           COUNT(oi.id)::INT AS item_count
      FROM reporting_private.recognized_sales_v2 o
      JOIN reporting_private.closed_order_items_v1 oi ON oi.order_id = o.id AND oi.is_cancelled = false
     WHERE TRUE
       AND o.voided_at IS NULL
       AND o.recognized_at IS NOT NULL
       AND ((o.recognized_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
       AND o.served_by IS NOT NULL
     GROUP BY o.served_by
  ),
  voids AS (
    SELECT o.voided_by                  AS staff_id,
           COUNT(*)::INT                AS voids_count,
           SUM(o.total)::NUMERIC(14,2)  AS voids_value
      FROM reporting_private.closed_pos_orders_v1 o
     WHERE o.voided_at IS NOT NULL
       AND ((o.voided_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
       AND o.voided_by IS NOT NULL
     GROUP BY o.voided_by
  ),
  refunds_agg AS (
    -- Lot A : la ligne `is_full_void` d'une annulation est déjà comptée dans
    -- `voids` ; seuls les remboursements partiels restent ici.
    SELECT r.refunded_by                AS staff_id,
           COUNT(*)::INT                AS refunds_count,
           SUM(r.total)::NUMERIC(14,2)  AS refunds_value
      FROM reporting_private.closed_refunds_v1 r
     WHERE ((r.created_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
       AND r.refunded_by IS NOT NULL
       AND NOT r.is_full_void
     GROUP BY r.refunded_by
  ),
  discounts AS (
    SELECT o.served_by                            AS staff_id,
           COUNT(*)::INT                          AS discount_orders_count,
           SUM(o.discount_amount)::NUMERIC(14,2)  AS discount_value
      FROM reporting_private.recognized_sales_v2 o
     WHERE TRUE
       AND o.voided_at IS NULL
       AND o.recognized_at IS NOT NULL
       AND o.discount_amount > 0
       AND ((o.recognized_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
       AND o.served_by IS NOT NULL
     GROUP BY o.served_by
  ),
  cancelled AS (
    SELECT oi.cancelled_by AS staff_id,
           COUNT(*)::INT   AS items_cancelled
      FROM reporting_private.closed_order_items_v1 oi
     WHERE oi.is_cancelled = true
       AND oi.cancelled_by IS NOT NULL
       AND oi.cancelled_at IS NOT NULL
       AND ((oi.cancelled_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
     GROUP BY oi.cancelled_by
  ),
  all_staff AS (
    SELECT staff_id FROM served
    UNION SELECT staff_id FROM voids
    UNION SELECT staff_id FROM refunds_agg
    UNION SELECT staff_id FROM discounts
    UNION SELECT staff_id FROM cancelled
  )
  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'staff_id',              a.staff_id,
      'staff_name',            COALESCE(up.full_name, '(unknown)'),
      'orders_served',         COALESCE(s.orders_served, 0),
      'revenue',               COALESCE(s.revenue, 0),
      'aov',                   CASE WHEN COALESCE(s.orders_served, 0) = 0 THEN 0
                                    ELSE ROUND(s.revenue / s.orders_served, 2) END,
      'items_per_order',       CASE WHEN COALESCE(s.orders_served, 0) = 0 THEN 0
                                    ELSE ROUND(COALESCE(i.item_count, 0)::numeric / s.orders_served, 2) END,
      'voids_count',           COALESCE(v.voids_count, 0),
      'voids_value',           COALESCE(v.voids_value, 0),
      'refunds_count',         COALESCE(r.refunds_count, 0),
      'refunds_value',         COALESCE(r.refunds_value, 0),
      'discount_orders_count', COALESCE(d.discount_orders_count, 0),
      'discount_value',        COALESCE(d.discount_value, 0),
      'items_cancelled',       COALESCE(c.items_cancelled, 0)
    ) ORDER BY COALESCE(s.revenue, 0) DESC
  ), '[]'::jsonb)
  INTO v_by_staff
  FROM all_staff a
  LEFT JOIN served      s ON s.staff_id = a.staff_id
  LEFT JOIN items       i ON i.staff_id = a.staff_id
  LEFT JOIN voids       v ON v.staff_id = a.staff_id
  LEFT JOIN refunds_agg r ON r.staff_id = a.staff_id
  LEFT JOIN discounts   d ON d.staff_id = a.staff_id
  LEFT JOIN cancelled   c ON c.staff_id = a.staff_id
  LEFT JOIN user_profiles up ON up.id = a.staff_id;

  RETURN jsonb_build_object(
    'period',   jsonb_build_object('start', v_start, 'end', v_end),
    'by_staff', v_by_staff
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_staff_performance_v4(text, text) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_staff_performance_v4(text, text) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_staff_performance_v4(text, text) IS
  'Performance par employé. Une annulation complète compte dans voids seulement, plus dans refunds (audit des rapports, lot A, 2026-12-04).';

DROP FUNCTION public.get_staff_performance_v3(text, text);
