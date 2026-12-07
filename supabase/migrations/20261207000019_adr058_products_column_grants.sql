-- ADR-058 — lecture des réglages de vitrine par le personnel.
--
-- `products` est lisible colonne par colonne depuis
-- 20261031000004_business_day_visibility.sql (tout sauf `current_stock`).
-- Les colonnes ajoutées par 20261207000001 n'avaient pas reçu ce droit :
-- la caisse recevait un 403 en lisant les combos (`is_delight_combo`).
-- Ces réglages ne portent aucune quantité ; ils sont lisibles comme le reste
-- du catalogue. `current_stock` reste fermé.

GRANT SELECT (
  display_day_end_rule,
  display_max_age_hours,
  display_feed,
  display_count_mode,
  is_delight_combo
) ON public.products TO authenticated;
