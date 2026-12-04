-- 20261205000001_stock_variance_v7_valued.sql
--
-- Audit des rapports, lot C (2026-12-05) — Stock Variance : chaque ligne porte
-- son unité et son coût unitaire.
--
-- `get_stock_variance_v6` ne servait que des quantités. L'écran additionnait
-- donc des grammes, des kilos et des pièces dans ses tuiles (« Losses »,
-- « Surplus found », « Waste declared ») : un total sans unité, donc sans sens.
--
-- v7 ajoute deux colonnes en fin de ligne :
--   · `unit`      = `products.unit`, l'unité de base des quantités du ledger ;
--   · `unit_cost` = `products.cost_price`, le coût moyen pondéré COURANT par
--     unité de base (le même que `get_wastage_report_v4` et
--     `get_stock_movement_ledger_v5` utilisent pour valoriser un mouvement).
-- L'écran valorise alors pertes et surplus en IDR : quantité × `unit_cost`.
-- C'est une valorisation au coût courant, pas au coût du jour du mouvement :
-- les pertes et les comptages ne portent pas de `unit_cost` dans le ledger
-- (relevé prod du 2026-12-05 : 0 sur 95 pertes, 0 sur 495 comptages).
--
-- Le reste est inchangé : bornes, gardes, identité
-- `closing = opening + stock_in + sold + consumed + wasted + corrected + other`,
-- tri par pertinence.
--
-- Le corps part de `pg_get_functiondef(get_stock_variance_v6)` (dev,
-- 2026-12-05). Seuls le nom, les deux colonnes de sortie et leur SELECT
-- changent.

CREATE FUNCTION public.get_stock_variance_v7(
  p_date_start timestamp with time zone DEFAULT NULL::timestamp with time zone,
  p_date_end   timestamp with time zone DEFAULT NULL::timestamp with time zone
)
 RETURNS TABLE(product_id uuid, product_name text, sku text, opening numeric, stock_in numeric, sold numeric, consumed numeric, wasted numeric, corrected numeric, other numeric, closing numeric, current_qty numeric, unit text, unit_cost numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.assert_stock_visible_v1();
  IF NOT has_permission(auth.uid(), 'reports.inventory.read') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_business_days_visible_v2(COALESCE(p_date_start,now()-interval '30 days')::date,GREATEST(COALESCE(p_date_end,now())::date,current_date));


  RETURN QUERY
  WITH bounds AS (
    SELECT COALESCE(p_date_start, now() - INTERVAL '30 days') AS ws,
           COALESCE(p_date_end,   now())                      AS we
  ),
  tail AS (
    SELECT sm.product_id AS pid,
           SUM(sm.quantity)                                    AS sum_since_start,
           SUM(sm.quantity) FILTER (WHERE sm.created_at > b.we) AS sum_after_end
    FROM stock_movements sm, bounds b
    WHERE sm.created_at >= b.ws
    GROUP BY sm.product_id
  ),
  win AS (
    SELECT sm.product_id AS pid,
      SUM(CASE WHEN sm.movement_type IN ('purchase','incoming','production_in')
               THEN sm.quantity ELSE 0 END) AS w_stock_in,
      SUM(CASE WHEN sm.movement_type IN ('sale','sale_void')
               THEN sm.quantity ELSE 0 END) AS w_sold,
      SUM(CASE WHEN sm.movement_type = 'production_out'
               THEN sm.quantity ELSE 0 END) AS w_consumed,
      SUM(CASE WHEN sm.movement_type = 'waste'
               THEN sm.quantity ELSE 0 END) AS w_wasted,
      SUM(CASE WHEN sm.movement_type IN ('opname_in','opname_out',
                                         'adjustment','adjustment_in','adjustment_out')
               THEN sm.quantity ELSE 0 END) AS w_corrected,
      SUM(CASE WHEN sm.movement_type NOT IN ('purchase','incoming','production_in',
                                             'sale','sale_void','production_out','waste',
                                             'opname_in','opname_out',
                                             'adjustment','adjustment_in','adjustment_out')
               THEN sm.quantity ELSE 0 END) AS w_other
    FROM stock_movements sm, bounds b
    WHERE sm.created_at BETWEEN b.ws AND b.we
    GROUP BY sm.product_id
  )
  SELECT
    p.id, p.name, p.sku,
    (p.current_stock - COALESCE(t.sum_since_start, 0))::DECIMAL(12,3) AS opening,
    COALESCE(w.w_stock_in, 0)::DECIMAL(12,3),
    COALESCE(w.w_sold, 0)::DECIMAL(12,3),
    COALESCE(w.w_consumed, 0)::DECIMAL(12,3),
    COALESCE(w.w_wasted, 0)::DECIMAL(12,3),
    COALESCE(w.w_corrected, 0)::DECIMAL(12,3),
    COALESCE(w.w_other, 0)::DECIMAL(12,3),
    (p.current_stock - COALESCE(t.sum_after_end, 0))::DECIMAL(12,3)   AS closing,
    p.current_stock::DECIMAL(12,3),
    p.unit,
    COALESCE(p.cost_price, 0)::numeric
  FROM products p
  LEFT JOIN tail t ON t.pid = p.id
  LEFT JOIN win  w ON w.pid = p.id
  WHERE p.deleted_at IS NULL
    AND p.track_inventory = true
    AND (w.pid IS NOT NULL OR p.current_stock <> 0)
  ORDER BY (ABS(COALESCE(w.w_corrected, 0)) + ABS(COALESCE(w.w_wasted, 0))) DESC, p.name ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_stock_variance_v7(timestamp with time zone, timestamp with time zone) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_stock_variance_v7(timestamp with time zone, timestamp with time zone) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_stock_variance_v7(timestamp with time zone, timestamp with time zone) IS
  'Stock Variance (reports.inventory.read). v7 (2026-12-05, audit des rapports lot C) : chaque ligne porte son unité et son coût unitaire courant, pour valoriser la démarque en IDR.';

DROP FUNCTION public.get_stock_variance_v6(timestamp with time zone, timestamp with time zone);
