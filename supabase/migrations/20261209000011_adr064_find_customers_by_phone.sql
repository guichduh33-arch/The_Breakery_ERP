-- ADR-064 décision 6 — le client tape son téléphone sur l'écran client ; la
-- caisse cherche le numéro EXACT et le caissier confirme le nom avant de
-- rattacher. Recherche dédiée, distincte de search_customers_v4 (ILIKE partiel) :
--   * les deux côtés sont réduits aux chiffres, puis au numéro national
--     indonésien (« +62… », « 62… » et « 0… » désignent le même numéro) ;
--   * au moins 8 chiffres nationaux, sinon aucun résultat (pas de balayage
--     sur un fragment) ;
--   * correspondance exacte seulement, clients supprimés exclus, 5 lignes au plus
--     (customers.phone est du texte libre, non unique : la caisse départage) ;
--   * même gate que search_customers_v4 (customers.read OU pos.sale.create),
--     même forme de ligne : le POS réutilise son chemin de rattachement.
-- Numéro 000011 : le préfixe 000010 est déjà pris par un chantier parallèle
-- (rapprochement bancaire), non encore fusionné.

CREATE OR REPLACE FUNCTION public._phone_national_digits_v1(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN d LIKE '62%' THEN substr(d, 3)
    WHEN d LIKE '0%'  THEN substr(d, 2)
    ELSE d
  END
  FROM (SELECT regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g') AS d) s;
$$;

COMMENT ON FUNCTION public._phone_national_digits_v1(text) IS
  'ADR-064 — numéro de téléphone réduit au numéro national indonésien (chiffres seuls, préfixe +62/62/0 retiré). Helper interne.';

CREATE OR REPLACE FUNCTION public.find_customers_by_phone_v1(p_phone text)
RETURNS TABLE(id uuid, name text, phone text, email text, customer_type customer_type,
  loyalty_points integer, lifetime_points integer, total_spent numeric, total_visits integer,
  last_visit_at timestamp with time zone, category_id uuid, category jsonb,
  created_at timestamp with time zone, updated_at timestamp with time zone,
  deleted_at timestamp with time zone, store_credit_balance numeric)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_caller_id UUID := auth.uid();
  v_national TEXT := public._phone_national_digits_v1(p_phone);
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT (has_permission(v_caller_id, 'customers.read') OR has_permission(v_caller_id, 'pos.sale.create')) THEN
    RAISE EXCEPTION 'permission denied: customers.read or pos.sale.create required' USING ERRCODE = '42501';
  END IF;
  -- Trop court (ou trop long pour un numéro) : aucun résultat, jamais d'erreur.
  IF length(v_national) < 8 OR length(v_national) > 15 THEN RETURN; END IF;
  RETURN QUERY
    SELECT c.id, c.name, c.phone, c.email, c.customer_type, c.loyalty_points, c.lifetime_points,
           c.total_spent, c.total_visits, c.last_visit_at, c.category_id,
           CASE WHEN cc.id IS NULL THEN NULL ELSE jsonb_build_object('id', cc.id, 'name', cc.name, 'slug', cc.slug,
             'color', cc.color, 'icon', cc.icon, 'price_modifier_type', cc.price_modifier_type,
             'discount_percentage', cc.discount_percentage, 'loyalty_enabled', cc.loyalty_enabled,
             'points_multiplier', cc.points_multiplier, 'is_default', cc.is_default) END,
           c.created_at, c.updated_at, c.deleted_at,
           c.store_credit_balance
    FROM customers c
    LEFT JOIN customer_categories cc ON cc.id = c.category_id AND cc.deleted_at IS NULL
    WHERE c.deleted_at IS NULL
      AND c.phone IS NOT NULL
      AND public._phone_national_digits_v1(c.phone) = v_national
    ORDER BY c.name, c.id
    LIMIT 5;
END;
$function$;

COMMENT ON FUNCTION public.find_customers_by_phone_v1(text) IS
  'ADR-064 décision 6 — clients dont le téléphone est EXACTEMENT ce numéro (chiffres, +62/62/0 équivalents, >= 8 chiffres), 5 au plus. Gate customers.read OU pos.sale.create.';

-- Droits : authenticated seulement ; anon n'hérite pas via PUBLIC.
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v1(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v1(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public._phone_national_digits_v1(text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.find_customers_by_phone_v1(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.find_customers_by_phone_v1(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.find_customers_by_phone_v1(text) TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
