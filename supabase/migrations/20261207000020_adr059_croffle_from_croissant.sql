-- ADR-059 — le Croffle sort de la vitrine : il est fait à la demande avec un
-- croissant de la vitrine.
--
-- Décision de Mamat du 2026-12-07 : la vente d'un Croffle, seul ou dans un
-- Morning Delight, retire un Croissant de la vitrine. Le Croffle n'a plus de
-- vitrine propre, ni de réserve Delight, ni de ligne au comptage du soir.
--
-- Effet, sans changer aucune fonction :
--   * vente seule : `track_inventory` faux et `deduct_stock` vrai sur la
--     production V3 (relevé en lecture seule du 2026-12-07) : la vente passe
--     par la recette (Croissant ×1) et le helper de vente retire le Croissant
--     de la vitrine ;
--   * dans un combo : un composant hors vitrine et sans suivi de stock passe
--     aussi par sa recette ; la famille `_delight_sale_source` rend `display`
--     pour un composant hors vitrine : le croissant est pris sur la vitrine,
--     pas sur la réserve ;
--   * disponibilité Delight : la famille `get_delight_reserve_availability` ne
--     liste que les produits de vitrine ; un composant absent de la liste
--     reste vendable à la caisse.
--
-- 20261207000002 range encore `Croffle` dans la liste Delight : ce réglage
-- n'a d'effet que sur un produit de vitrine. Il est remis à `excluded` ici
-- pour que le catalogue dise la même chose que la vente.
-- Le Croffle n'existe pas sur la base dev : la notice compte 0 ligne.

DO $mig$
DECLARE
  v_n int;
BEGIN
  UPDATE public.products
     SET is_display_item = false,
         display_count_mode = 'excluded'
   WHERE deleted_at IS NULL
     AND lower(btrim(name)) = 'croffle';
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'adr059 croffle hors vitrine : % produit(s)', v_n;
END
$mig$;
