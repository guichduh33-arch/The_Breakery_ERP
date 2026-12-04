-- 20261205000002_stock_movement_ledger_v6_true_balance.sql
--
-- Audit des rapports, lot C (2026-12-05) — Stock Movement History : le solde
-- reste le vrai stock quand on filtre par type de mouvement.
--
-- `get_stock_movement_ledger_v5` appliquait le filtre de type (et de section)
-- AVANT de calculer l'ouverture et le cumul. Filtrer sur « waste » donnait donc
-- un solde qui ne cumulait que les pertes, depuis une ouverture qui ne comptait
-- que les pertes passées : un nombre sans rapport avec le stock du produit.
--
-- v6 calcule l'ouverture et le cumul sur TOUS les mouvements du produit, puis
-- filtre les lignes à afficher. Une ligne filtrée garde ainsi « Opening » =
-- stock juste avant ce mouvement et « Balance » = stock juste après. Le filtre
-- de produit reste appliqué avant le calcul : il ne change pas le stock d'un
-- produit. Le stock est global (ADR-027) : le filtre de section ne change pas
-- non plus le solde, il choisit seulement les lignes.
--
-- Le reste est inchangé : signature, gardes, visibilité de l'ouverture,
-- plafond de lignes, forme du JSON.
--
-- Le corps part de `pg_get_functiondef(get_stock_movement_ledger_v5)` (dev,
-- 2026-12-05). Seuls le nom, la CTE `opening` (sans filtre de type ni de
-- section) et le découpage de `in_range` en `base` + `in_range` changent.

CREATE FUNCTION public.get_stock_movement_ledger_v6(
  p_start text,
  p_end text,
  p_product_id uuid DEFAULT NULL::uuid,
  p_movement_type text DEFAULT NULL::text,
  p_section_id uuid DEFAULT NULL::uuid,
  p_limit integer DEFAULT 5000
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_id UUID        := auth.uid();
  v_tz        TEXT        := current_setting('TimeZone');
  v_start     TIMESTAMPTZ := (p_start::date)::timestamp           AT TIME ZONE v_tz;
  v_end_excl  TIMESTAMPTZ := ((p_end::date + 1))::timestamp       AT TIME ZONE v_tz;
  v_limit     INT         := LEAST(GREATEST(p_limit, 1), 10000);
  v_lines     JSONB;
  v_count     INT;
  v_total     INT;
  v_activation date;
  v_opening_visible boolean;
BEGIN
  PERFORM public.assert_stock_visible_v1();
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  PERFORM public.assert_business_days_visible_v2(COALESCE(NULLIF(p_start::text,''),current_date::text)::date,COALESCE(NULLIF(p_end::text,''),current_date::text)::date);

  IF NOT (has_permission(v_caller_id, 'inventory.read')
          OR has_permission(v_caller_id, 'reports.inventory.read')) THEN
    RAISE EXCEPTION 'Permission denied: inventory.read' USING ERRCODE = '42501';
  END IF;

  SELECT activated_on INTO v_activation FROM business_day_visibility_config WHERE id;
  v_opening_visible := is_business_owner_v1() OR p_start::date <= v_activation OR
    (SELECT count(*) FROM business_day_releases WHERE day >= v_activation AND day < p_start::date)
      = p_start::date - v_activation;

  WITH opening AS (
    -- Tous les types et toutes les sections : l'ouverture est le stock réel.
    SELECT sm.product_id, SUM(sm.quantity) AS opening_qty
    FROM stock_movements sm
    WHERE sm.created_at < v_start
      AND (p_product_id IS NULL OR sm.product_id = p_product_id)
    GROUP BY sm.product_id
  ),
  base AS (
    -- Le cumul court sur tous les mouvements du produit dans la fenêtre.
    SELECT
      sm.id,
      sm.product_id,
      p.name                    AS product_name,
      c.name                    AS product_group,
      sm.movement_type::text    AS movement_type,
      sm.quantity,
      sm.unit,
      COALESCE(p.cost_price, 0) AS price,
      sm.reference_type,
      sm.reference_id,
      sm.reason,
      sm.created_at,
      sm.created_by,
      sm.from_section_id,
      sm.to_section_id,
      COALESCE(o.opening_qty, 0)
        + SUM(sm.quantity) OVER (
            PARTITION BY sm.product_id
            ORDER BY sm.created_at, sm.id
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
          ) AS balance_qty
    FROM stock_movements sm
    JOIN products p ON p.id = sm.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN opening o ON o.product_id = sm.product_id
    WHERE sm.created_at >= v_start
      AND sm.created_at <  v_end_excl
      AND (p_product_id IS NULL OR sm.product_id = p_product_id)
  ),
  in_range AS (
    -- Les filtres de type et de section choisissent les lignes, après le cumul.
    SELECT b.*, ord.order_number AS reference_label
    FROM base b
    LEFT JOIN reporting_private.closed_pos_orders_v1 ord ON b.reference_type = 'orders' AND ord.id = b.reference_id
    WHERE (p_movement_type IS NULL OR b.movement_type = p_movement_type)
      AND (p_section_id    IS NULL OR b.from_section_id = p_section_id OR b.to_section_id = p_section_id)
    ORDER BY b.product_name, b.created_at, b.id
    LIMIT v_limit + 1
  ),
  numbered AS (
    SELECT ir.*, ROW_NUMBER() OVER (ORDER BY ir.product_name, ir.created_at, ir.id) AS rn
    FROM in_range ir
  )
  SELECT
    COALESCE(
      jsonb_agg(jsonb_build_object(
        'id',              n.id,
        'movement_date',   (n.created_at AT TIME ZONE v_tz)::date,
        'created_time',    n.created_at,
        'movement_type',   n.movement_type,
        'product_id',      n.product_id,
        'product_name',    n.product_name,
        'product_group',   n.product_group,
        'unit',            n.unit,
        'incoming_qty',    GREATEST(n.quantity, 0),
        'outgoing_qty',    GREATEST(-n.quantity, 0),
        'beginning_qty',   CASE WHEN v_opening_visible THEN n.balance_qty - n.quantity ELSE NULL END,
        'balance_qty',     CASE WHEN v_opening_visible THEN n.balance_qty ELSE NULL END,
        'price',           n.price,
        'movement_amount', n.quantity * n.price,
        'reference_type',  n.reference_type,
        'reference_id',    n.reference_id,
        'reason',          n.reason,
        'reference_label', n.reference_label,
        'created_by_name', up.full_name
      ) ORDER BY n.product_name, n.created_at, n.id)
      FILTER (WHERE n.rn <= v_limit),
      '[]'::jsonb
    ),
    COUNT(*) FILTER (WHERE n.rn <= v_limit)::int,
    COUNT(*)::int
  INTO v_lines, v_count, v_total
  FROM numbered n
  LEFT JOIN user_profiles up ON up.id = n.created_by;

  RETURN jsonb_build_object(
    'lines',     v_lines,
    'truncated', v_total > v_limit,
    'row_count', v_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_stock_movement_ledger_v6(text, text, uuid, text, uuid, integer) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_stock_movement_ledger_v6(text, text, uuid, text, uuid, integer) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_stock_movement_ledger_v6(text, text, uuid, text, uuid, integer) IS
  'Fiche de stock (inventory.read ou reports.inventory.read). v6 (2026-12-05, audit des rapports lot C) : ouverture et solde calculés sur tous les mouvements du produit ; les filtres de type et de section ne choisissent que les lignes.';

DROP FUNCTION public.get_stock_movement_ledger_v5(text, text, uuid, text, uuid, integer);
