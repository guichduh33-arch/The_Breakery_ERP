-- ADR-058, lot L1a, spécification 058x sections 5 et 7 — réserve Delight.
--
-- 1. Table `display_delight_reserve` : une ligne par jour métier de vente et
--    par produit. Le comptage du jour D (lot L1b) crée la réserve du jour D+1 ;
--    le combo Delight vendu le jour D prend sur la réserve du jour D ; le
--    comptage expire les réserves non vendues. Écrite par les RPC seulement :
--    RLS active, aucune politique, aucun droit direct.
--    Invariant : vendu + expiré <= entré (un rejeu hors ligne en manque fait
--    tomber la réserve à zéro, le manque va dans `audit_logs`).
-- 2. Helper `_delight_sale_source_v1(combo, composant)` : la source de vitrine
--    d'un composant de combo vendu — `delight_reserve` si le combo est
--    `is_delight_combo` et le composant un produit de vitrine de règle
--    `delight_reserve`, sinon `display`. Le helper de vente ne connaît pas le
--    combo (spécification, section 5) : l'appelant lui passe cette source.
-- 3. RPC `get_delight_reserve_availability_v1()` : pour le jour métier courant,
--    les produits de vitrine de règle `delight_reserve` avec un seul booléen
--    `available`, sans quantité (décision 3). Droit : celui de vendre
--    (`pos.sale.create`). Elle ignore les paniers en cours et les autres
--    terminaux : un refus au paiement reste possible.
--
-- Jour métier de la réserve à la vente = `current_date`. Le fuseau de session
-- de la base est `Asia/Makassar` (constante de déploiement, ADR-019).

CREATE TABLE public.display_delight_reserve (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_day      date NOT NULL,
  product_id        uuid NOT NULL REFERENCES public.products(id),
  quantity_in       numeric(10,3) NOT NULL DEFAULT 0,
  quantity_sold     numeric(10,3) NOT NULL DEFAULT 0,
  quantity_expired  numeric(10,3) NOT NULL DEFAULT 0,
  source_closing_id uuid REFERENCES public.display_day_closings(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT display_delight_reserve_day_product_key UNIQUE (business_day, product_id),
  CONSTRAINT display_delight_reserve_quantity_in_check CHECK (quantity_in >= 0),
  CONSTRAINT display_delight_reserve_quantity_sold_check CHECK (quantity_sold >= 0),
  CONSTRAINT display_delight_reserve_quantity_expired_check CHECK (quantity_expired >= 0),
  CONSTRAINT display_delight_reserve_balance_check
    CHECK (quantity_sold + quantity_expired <= quantity_in)
);

CREATE INDEX display_delight_reserve_product_idx
  ON public.display_delight_reserve (product_id, business_day);

ALTER TABLE public.display_delight_reserve ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.display_delight_reserve FROM PUBLIC;
REVOKE ALL ON TABLE public.display_delight_reserve FROM anon;
REVOKE ALL ON TABLE public.display_delight_reserve FROM authenticated;

COMMENT ON TABLE public.display_delight_reserve IS
  'ADR-058 : réserve Delight par jour métier de vente et produit. Écrite par les RPC seulement (RLS, aucun droit direct).';

CREATE FUNCTION public._delight_sale_source_v1(p_combo_id uuid, p_component_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.products c
                  WHERE c.id = p_combo_id AND c.is_delight_combo)
     AND EXISTS (SELECT 1 FROM public.products p
                  WHERE p.id = p_component_id
                    AND COALESCE(p.is_display_item, false)
                    AND p.display_day_end_rule = 'delight_reserve')
    THEN 'delight_reserve'
    ELSE 'display'
  END
$function$;

REVOKE EXECUTE ON FUNCTION public._delight_sale_source_v1(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._delight_sale_source_v1(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public._delight_sale_source_v1(uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public._delight_sale_source_v1(uuid, uuid) TO service_role;

CREATE FUNCTION public.get_delight_reserve_availability_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'pos.sale.create') THEN
    RAISE EXCEPTION 'permission_denied: pos.sale.create' USING ERRCODE = 'P0003';
  END IF;

  RETURN jsonb_build_object(
    'business_day', current_date,
    'products', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'product_id', p.id,
               'available',  COALESCE(r.quantity_in - r.quantity_sold - r.quantity_expired, 0) > 0
             ) ORDER BY p.name)
        FROM public.products p
        LEFT JOIN public.display_delight_reserve r
          ON r.product_id = p.id AND r.business_day = current_date
       WHERE p.deleted_at IS NULL
         AND COALESCE(p.is_active, true)
         AND COALESCE(p.is_display_item, false)
         AND p.display_day_end_rule = 'delight_reserve'
    ), '[]'::jsonb)
  );
END
$function$;

REVOKE EXECUTE ON FUNCTION public.get_delight_reserve_availability_v1() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_delight_reserve_availability_v1() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_delight_reserve_availability_v1() TO authenticated, service_role;

COMMENT ON FUNCTION public.get_delight_reserve_availability_v1() IS
  'ADR-058 : disponibilité de la réserve Delight du jour métier courant, un booléen par produit, sans quantité. Droit pos.sale.create.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
