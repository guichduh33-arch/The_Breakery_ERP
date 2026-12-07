-- ADR-058, lot L1b, spécification 058x sections 6.2, 6.4, 6.6 et 8 — schéma
-- du comptage de vitrine neuf.
--
-- 1. `business_config.display_count_blocks_close` (défaut faux) : le seul
--    interrupteur du chantier (sections 6.2 et 8). Il ne change que par le
--    geste d'activation du propriétaire (famille `activate_display_count`),
--    qui pose un réglage local à sa transaction : une écriture directe de la
--    colonne, même par un SUPER_ADMIN autorisé à écrire `business_config`, est
--    refusée (`display_count_switch_requires_activation`). Il n'existe pas de
--    geste d'extinction : revenir en arrière est une migration.
-- 2. Lignes de comptage : trois colonnes neuves, remplies par le comptage neuf
--    seulement (une ligne ancienne les garde à NULL / 0) :
--    `day_end_rule` et `count_mode` (réglages du produit au moment du
--    comptage), `transfer_qty` (pièces sorties en `freeze` ou en
--    `reserve_transfer`). La perte de règle (`discard`, âge) réutilise
--    `waste_qty` / `waste_declaration_id` / `waste_reason_code`.
--    La référence (`expected_qty`) est le solde de vitrine à l'envoi,
--    `reference_basis = 'display'`.
-- 3. `display_day_count_remarks` : une remarque par produit dû (écart
--    positif) d'un comptage, append-only, écrite par la RPC des remarques
--    seulement (RLS sans politique, aucun droit direct).
-- 4. Deux helpers internes : l'état de l'interrupteur, et la complétude du
--    comptage d'un jour métier (section 6.6) — un comptage ancien (aucune
--    ligne `display`) est complet dès qu'il existe.

ALTER TABLE public.business_config
  ADD COLUMN display_count_blocks_close boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.business_config.display_count_blocks_close IS
  'ADR-058 : comptage de vitrine neuf actif et garde de clôture. Change seulement par activate_display_count.';

CREATE FUNCTION stock_private.guard_display_count_switch_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.display_count_blocks_close)
     OR (TG_OP = 'UPDATE' AND NEW.display_count_blocks_close IS DISTINCT FROM OLD.display_count_blocks_close) THEN
    IF COALESCE(current_setting('breakery.display_count_activation', true), '') <> 'on' THEN
      RAISE EXCEPTION 'display_count_switch_requires_activation' USING ERRCODE = 'P0003';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION stock_private.guard_display_count_switch_v1() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER display_count_switch_guard
  BEFORE INSERT OR UPDATE ON public.business_config
  FOR EACH ROW EXECUTE FUNCTION stock_private.guard_display_count_switch_v1();

ALTER TABLE public.display_day_closing_items
  ADD COLUMN day_end_rule public.display_day_end_rule,
  ADD COLUMN count_mode public.display_count_mode,
  ADD COLUMN transfer_qty numeric(10,3) NOT NULL DEFAULT 0 CHECK (transfer_qty >= 0);

COMMENT ON COLUMN public.display_day_closing_items.transfer_qty IS
  'ADR-058 : pièces sorties de la vitrine au comptage en freeze ou en reserve_transfer.';

CREATE TABLE public.display_day_count_remarks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closing_id      uuid NOT NULL REFERENCES public.display_day_closings(id),
  product_id      uuid NOT NULL REFERENCES public.products(id),
  missing_qty     numeric(10,3) NOT NULL CHECK (missing_qty > 0),
  waste_reason    public.waste_reason NOT NULL,
  note            text NOT NULL CHECK (length(btrim(note)) >= 3 AND length(note) <= 2000),
  declaration_id  uuid NOT NULL REFERENCES public.stock_declarations(id),
  recorded_by     uuid NOT NULL REFERENCES public.user_profiles(id),
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  idempotency_key uuid NOT NULL,
  request         jsonb NOT NULL,
  CONSTRAINT display_day_count_remarks_closing_product_key UNIQUE (closing_id, product_id)
);

CREATE INDEX display_day_count_remarks_idempotency_idx
  ON public.display_day_count_remarks (idempotency_key);

ALTER TABLE public.display_day_count_remarks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.display_day_count_remarks FROM PUBLIC, anon, authenticated;

CREATE TRIGGER display_day_count_remarks_immutable
  BEFORE UPDATE OR DELETE ON public.display_day_count_remarks
  FOR EACH ROW EXECUTE FUNCTION stock_private.reject_display_count_rewrite_v1();

COMMENT ON TABLE public.display_day_count_remarks IS
  'ADR-058 : remarques dues sur les pièces manquantes d''un comptage de vitrine (append-only).';

CREATE FUNCTION stock_private.display_count_active_v1()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT display_count_blocks_close FROM public.business_config ORDER BY id LIMIT 1), false)
$function$;

CREATE FUNCTION stock_private.display_day_count_complete_v1(p_business_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.display_day_closings c
                  WHERE c.business_day = p_business_day AND c.revision = 1)
     AND NOT EXISTS (
       -- Le manquant dû se lit sur la DERNIÈRE révision du jour ; les remarques
       -- restent rattachées à la révision 1, et une remarque donnée reste acquise.
       SELECT 1
         FROM public.display_day_closings c
         JOIN public.display_day_closing_items i ON i.closing_id = c.id
         JOIN public.display_day_closings c1
           ON c1.business_day = p_business_day AND c1.revision = 1
        WHERE c.business_day = p_business_day
          AND c.revision = (SELECT max(m.revision) FROM public.display_day_closings m
                             WHERE m.business_day = p_business_day)
          AND i.reference_basis = 'display'
          AND i.expected_qty - i.remaining_qty > 0
          AND NOT EXISTS (SELECT 1 FROM public.display_day_count_remarks r
                           WHERE r.closing_id = c1.id AND r.product_id = i.product_id))
$function$;

REVOKE ALL ON FUNCTION stock_private.display_count_active_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION stock_private.display_day_count_complete_v1(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION stock_private.display_count_active_v1() TO service_role;
GRANT EXECUTE ON FUNCTION stock_private.display_day_count_complete_v1(date) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
