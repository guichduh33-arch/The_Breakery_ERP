-- Audit des rapports, lot A (2026-12-04) — et S3-23 : les ventes par heure
-- lisent TOUTE la période, au grain jour de semaine × heure.
--
-- `get_sales_by_hour_v5(p_date)` ne lit qu'un jour : le rapport du back-office
-- prenait la borne haute de la période et taisait le reste. Une nouvelle
-- famille plutôt qu'un bump : la caisse appelle la v5 pour l'indicateur de
-- vitesse de service (`apps/pos/.../useServiceSpeed.ts`) sur le jour ouvert,
-- et une caisse se met à jour bien après le back-office. La v5 reste intacte.
--
-- Définition du chiffre IDENTIQUE à la v5 : `SUM(o.total)` des ventes
-- reconnues (`recognized_sales_v2`, B2B au jour de sa livraison, ADR-053),
-- annulations exclues, jour et heure au fuseau de `business_config`.
--
-- Garde et filtres alignés sur `get_sales_by_category_v7` (corps live du
-- 2026-12-04) : jours métier visibles, `reports.sales.read`, puis les trois
-- filtres de commande du socle S3-22. Une plage de plus de 366 jours est
-- refusée plutôt que tronquée en silence.
--
-- Sortie : 168 lignes, toujours — jour ISO 1 (lundi) à 7 × heure 0 à 23,
-- zéro-remplies. Le back-office en tire la série horaire et la carte.
CREATE OR REPLACE FUNCTION public.get_sales_by_hour_range_v1(
  p_date_start date,
  p_date_end   date,
  p_filters    jsonb DEFAULT '{}'::jsonb
)
 RETURNS TABLE(dow integer, hour integer, total numeric, order_count integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- Filtres optionnels : NULL = pas de filtre (clé absente, null ou chaîne vide).
  v_f_order_type     text := NULLIF(p_filters->>'order_type', '');
  v_f_payment_method text := NULLIF(p_filters->>'payment_method', '');
  v_f_table_number   text := NULLIF(p_filters->>'table_number', '');
BEGIN
  PERFORM public.assert_business_days_visible_v2(p_date_start, p_date_end);
  IF NOT has_permission(auth.uid(), 'reports.sales.read') THEN
    RAISE EXCEPTION 'permission denied: reports.sales.read required'
      USING ERRCODE = '42501';
  END IF;
  IF p_date_end - p_date_start > 366 THEN
    RAISE EXCEPTION 'range_too_long: 366 days maximum' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH cfg AS (
    SELECT COALESCE(MAX(timezone), 'Asia/Makassar') AS tz
      FROM business_config WHERE id = 1
  ),
  bucketed AS (
    SELECT EXTRACT(ISODOW FROM (o.recognized_at AT TIME ZONE (SELECT tz FROM cfg)))::INT AS dow,
           EXTRACT(HOUR   FROM (o.recognized_at AT TIME ZONE (SELECT tz FROM cfg)))::INT AS hour,
           o.total
      FROM reporting_private.recognized_sales_v2 o
     WHERE TRUE
       AND o.recognized_at IS NOT NULL
       AND o.voided_at IS NULL
       AND ((o.recognized_at AT TIME ZONE (SELECT tz FROM cfg)))::date
           BETWEEN p_date_start AND p_date_end
       AND (v_f_order_type IS NULL OR o.order_type::text = v_f_order_type)
       AND (v_f_payment_method IS NULL OR EXISTS (
         SELECT 1 FROM reporting_private.closed_order_payments_v1 op
          WHERE op.order_id = o.id AND op.method::text = v_f_payment_method
       ))
       AND (v_f_table_number IS NULL OR o.table_number = v_f_table_number)
  ),
  rolled AS (
    SELECT b.dow, b.hour,
           SUM(b.total)::DECIMAL(14,2) AS total,
           COUNT(*)::INT               AS order_count
      FROM bucketed b
     GROUP BY b.dow, b.hour
  ),
  grid AS (
    SELECT d.dow, h.hour
      FROM generate_series(1, 7) AS d(dow)
     CROSS JOIN generate_series(0, 23) AS h(hour)
  )
  SELECT grid.dow,
         grid.hour,
         COALESCE(rolled.total, 0::DECIMAL(14,2)) AS total,
         COALESCE(rolled.order_count, 0)          AS order_count
    FROM grid
    LEFT JOIN rolled ON rolled.dow = grid.dow AND rolled.hour = grid.hour
   ORDER BY grid.dow, grid.hour;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_sales_by_hour_range_v1(date, date, jsonb) FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_sales_by_hour_range_v1(date, date, jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.get_sales_by_hour_range_v1(date, date, jsonb) IS
  'Ventes par jour de semaine ISO × heure sur une période (168 lignes). Même chiffre que get_sales_by_hour_v5, qui reste pour la caisse (audit des rapports, lot A, 2026-12-04).';
