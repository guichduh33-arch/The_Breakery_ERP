-- ADR-064 (décisions 1 et 2) — montant éligible d'une commande et points gagnés.
--
-- Helpers internes, appelés par les trois fonctions de paiement après
-- l'écriture des lignes, de la remise, du rachat et des promotions de la
-- commande. Aucun grant applicatif (postgres, service_role).
--
-- Montant éligible = somme des line_total des lignes qui comptent, moins le
-- bon utilisé (orders.loyalty_redemption_amount : un bon n'est pas une remise,
-- choix de méthode de l'ADR), plancher 0, puis la même mise en forme fiscale
-- que orders.total (_pb1_split_v1 : inchangé si la taxe est incluse, taxe
-- ajoutée sinon). Si toutes les lignes comptent et sans rachat, le montant
-- éligible est exactement orders.total.
--
-- Ne comptent pas (décision 2) :
--   * une ligne annulée (is_cancelled), hors total de la commande ;
--   * une ligne de combo Morning Delight (products.is_delight_combo) ;
--   * une ligne qui porte une remise :
--       - remise de ligne : order_items.discount_amount > 0 ;
--       - promotion : ligne cadeau (is_promo_gift), ligne rattachée à une
--         promotion (order_items.promotion_id), ou ligne visée par une
--         promotion appliquée à la commande (promotion_applications.amount > 0)
--         dont la portée désigne des lignes : pourcentage ou montant fixe de
--         portée produit ou catégorie, bogo (produits déclencheurs et
--         récompensés), bundle (produits du lot) ;
--       - remise de catégorie client : la remise n'est enregistrée nulle part
--         sur la ligne ; elle est portée par son prix. Le résolveur serveur
--         (_resolve_line_price_v2 → _resolve_b2b_line_price_v1) prend le prix
--         négocié, puis le prix de catégorie (get_customer_product_price :
--         wholesale, discount_percentage, custom), puis products.retail_price.
--         Une ligne hors combo dont order_items.unit_price est inférieur au
--         retail_price du produit porte donc une remise de prix client. Le
--         combo est exclu de ce test : son prix vient de _resolve_combo_price_v1,
--         jamais d'une grille client ;
--   * toutes les lignes si la commande porte une remise sur le ticket entier :
--     orders.discount_amount > 0, ou une promotion appliquée (amount > 0) qui
--     ne désigne pas de lignes (portée panier, seuil, ou promotion introuvable).

CREATE OR REPLACE FUNCTION public._loyalty_eligible_amount_v1(p_order_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_lines numeric;
  v_base  numeric;
  v_total numeric;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  -- Remise sur le ticket entier : aucune ligne ne compte.
  IF COALESCE(v_order.discount_amount, 0) > 0 THEN
    RETURN 0;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM promotion_applications pa
      LEFT JOIN promotions pr ON pr.id = pa.promotion_id
     WHERE pa.order_id = p_order_id
       AND pa.amount > 0
       AND NOT COALESCE(
             (pr.type IN ('percentage', 'fixed_amount') AND pr.scope IN ('product', 'category'))
             OR pr.type IN ('bogo', 'bundle'),
             false)
  ) THEN
    RETURN 0;
  END IF;

  SELECT COALESCE(SUM(oi.line_total), 0)
    INTO v_lines
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
   WHERE oi.order_id = p_order_id
     AND NOT COALESCE(oi.is_cancelled, false)
     AND NOT COALESCE(oi.is_promo_gift, false)
     AND oi.promotion_id IS NULL
     AND COALESCE(oi.discount_amount, 0) = 0
     AND NOT p.is_delight_combo
     AND NOT (p.product_type <> 'combo' AND COALESCE(oi.unit_price, p.retail_price) < p.retail_price)
     AND NOT EXISTS (
       SELECT 1
         FROM promotion_applications pa
         JOIN promotions pr ON pr.id = pa.promotion_id
        WHERE pa.order_id = p_order_id
          AND pa.amount > 0
          AND (
               (pr.type IN ('percentage', 'fixed_amount') AND pr.scope = 'product'
                  AND oi.product_id = ANY (COALESCE(pr.scope_product_ids, '{}')))
            OR (pr.type IN ('percentage', 'fixed_amount') AND pr.scope = 'category'
                  AND p.category_id = ANY (COALESCE(pr.scope_category_ids, '{}')))
            OR (pr.type = 'bogo'
                  AND (oi.product_id = ANY (COALESCE(pr.bogo_trigger_product_ids, '{}'))
                    OR oi.product_id = ANY (COALESCE(pr.bogo_reward_product_ids, '{}'))))
            OR (pr.type = 'bundle'
                  AND oi.product_id = ANY (COALESCE(pr.bundle_product_ids, '{}')))
          )
     );

  -- Un bon utilisé n'est pas une remise : sa valeur est retirée du montant.
  v_base := GREATEST(v_lines - COALESCE(v_order.loyalty_redemption_amount, 0), 0);
  SELECT s.total INTO v_total FROM _pb1_split_v1(v_base) s;
  RETURN COALESCE(v_total, 0);
END
$function$;

COMMENT ON FUNCTION public._loyalty_eligible_amount_v1(uuid) IS
  'ADR-064 : montant éligible aux points d''une commande (même base que orders.total), lignes remisées, promues et Morning Delight exclues, bon déduit. Interne.';

CREATE OR REPLACE FUNCTION public._loyalty_points_for_order_v1(p_order_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT FLOOR(public._loyalty_eligible_amount_v1(p_order_id) / bc.loyalty_tranche_amount)::integer
    FROM public.business_config bc
   WHERE bc.id = 1;
$function$;

COMMENT ON FUNCTION public._loyalty_points_for_order_v1(uuid) IS
  'ADR-064 décision 1 : 1 point par tranche complète de business_config.loyalty_tranche_amount de montant éligible. Interne.';

REVOKE EXECUTE ON FUNCTION public._loyalty_eligible_amount_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._loyalty_points_for_order_v1(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._loyalty_eligible_amount_v1(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public._loyalty_points_for_order_v1(uuid) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
