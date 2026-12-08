-- ADR-058 — le personnel lit les réglages de vitrine du catalogue
-- (20261207000019_adr058_products_column_grants.sql), jamais `current_stock`.
-- Sans ce droit, la caisse reçoit un 403 en lisant les combos.
-- Lecture seule, transaction annulée.
BEGIN;
SELECT plan(6);

SELECT ok(has_column_privilege('authenticated', 'public.products', 'is_delight_combo', 'SELECT'),
  'G1 is_delight_combo lisible');
SELECT ok(has_column_privilege('authenticated', 'public.products', 'display_feed', 'SELECT'),
  'G2 display_feed lisible');
SELECT ok(has_column_privilege('authenticated', 'public.products', 'display_count_mode', 'SELECT'),
  'G3 display_count_mode lisible');
SELECT ok(has_column_privilege('authenticated', 'public.products', 'display_day_end_rule', 'SELECT'),
  'G4 display_day_end_rule lisible');
SELECT ok(has_column_privilege('authenticated', 'public.products', 'display_max_age_hours', 'SELECT'),
  'G5 display_max_age_hours lisible');
SELECT ok(NOT has_column_privilege('authenticated', 'public.products', 'current_stock', 'SELECT'),
  'G6 current_stock reste fermé');

SELECT * FROM finish();
ROLLBACK;
