-- ADR-058, lot L1a, spécification 058x sections 2 et 3 — réglages de vitrine
-- par produit et nouveaux types de mouvement de vitrine.
--
-- 1. Trois enums neufs, source unique des réglages (caisse et back-office
--    lisent les types générés) : règle de fin de journée, alimentation de la
--    vitrine, place au comptage du soir.
-- 2. Cinq colonnes neuves sur `products` : les quatre réglages de vitrine et la
--    désignation du combo qui consomme la réserve Delight. Les réglages n'ont
--    d'effet que si `is_display_item` est vrai.
-- 3. Quatre valeurs ajoutées à `display_movement_type` (jamais retirées) :
--    `production_in`, `count_adjustment`, `freeze`, `reserve_transfer`.
--    `ALTER TYPE ... ADD VALUE` ne peut pas être utilisé dans la transaction qui
--    l'ajoute : aucune fonction de ce fichier ne s'en sert, les migrations
--    suivantes les utilisent.
-- 4. Retrait du `CHECK (quantity >= 0)` de `display_stock` : la vitrine peut
--    devenir négative (« vendu avant que la production soit enregistrée »).
--    La production suivante la remonte, le comptage du soir la remet au réel.

CREATE TYPE public.display_day_end_rule AS ENUM ('keep', 'discard', 'freeze', 'delight_reserve');
CREATE TYPE public.display_feed AS ENUM ('production', 'manual');
CREATE TYPE public.display_count_mode AS ENUM ('required', 'optional', 'excluded');

COMMENT ON TYPE public.display_day_end_rule IS
  'ADR-058 : sort du reste de vitrine au comptage du soir (garder, jeter, congeler, réserve Delight du lendemain).';
COMMENT ON TYPE public.display_feed IS
  'ADR-058 : production = la production enregistrée alimente la vitrine ; manual = seule la mise en vitrine l''alimente.';
COMMENT ON TYPE public.display_count_mode IS
  'ADR-058 : place du produit à l''écran de comptage du soir (requis, facultatif, exclu).';

ALTER TABLE public.products
  ADD COLUMN display_day_end_rule public.display_day_end_rule NOT NULL DEFAULT 'keep',
  ADD COLUMN display_max_age_hours integer,
  ADD COLUMN display_feed public.display_feed NOT NULL DEFAULT 'production',
  ADD COLUMN display_count_mode public.display_count_mode NOT NULL DEFAULT 'required',
  ADD COLUMN is_delight_combo boolean NOT NULL DEFAULT false;

ALTER TABLE public.products
  ADD CONSTRAINT products_display_max_age_hours_check
    CHECK (display_max_age_hours IS NULL OR display_max_age_hours > 0),
  ADD CONSTRAINT products_is_delight_combo_check
    CHECK (NOT is_delight_combo OR product_type = 'combo');

COMMENT ON COLUMN public.products.display_day_end_rule IS
  'ADR-058 : règle de fin de journée du reste de vitrine. Sans effet si is_display_item est faux.';
COMMENT ON COLUMN public.products.display_max_age_hours IS
  'ADR-058 : durée maximale en vitrine, en heures ; NULL = aucune. Vitrine seulement (ADR-004 inchangé pour le stock général).';
COMMENT ON COLUMN public.products.display_feed IS
  'ADR-058 : production = la production enregistrée alimente la vitrine ; manual = mise en vitrine seulement.';
COMMENT ON COLUMN public.products.display_count_mode IS
  'ADR-058 : required = comptage exigé ; optional = facultatif ; excluded = absent de l''écran de comptage.';
COMMENT ON COLUMN public.products.is_delight_combo IS
  'ADR-058 : combo Morning Delight ; ses composants display_day_end_rule = delight_reserve prennent sur la réserve Delight du jour.';

ALTER TYPE public.display_movement_type ADD VALUE IF NOT EXISTS 'production_in';
ALTER TYPE public.display_movement_type ADD VALUE IF NOT EXISTS 'count_adjustment';
ALTER TYPE public.display_movement_type ADD VALUE IF NOT EXISTS 'freeze';
ALTER TYPE public.display_movement_type ADD VALUE IF NOT EXISTS 'reserve_transfer';

ALTER TABLE public.display_stock DROP CONSTRAINT display_stock_quantity_check;
