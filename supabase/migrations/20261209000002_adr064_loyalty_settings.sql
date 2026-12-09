-- ADR-064 (fidélité, carte à dix points) — les trois réglages du programme.
--
-- Choix de méthode de l'ADR : montant d'une tranche (50 000 IDR), points par
-- bon (10), valeur d'un bon (30 000 IDR) sont des réglages de la configuration
-- générale, modifiables par le propriétaire depuis le back-office.
--
-- Additif, sur le précédent 20261109000002_kot_copies_waiter.sql :
-- set_setting_v13 / get_settings_by_category_v10 NE sont PAS bumpées. Le
-- bundle POS LAN, mis à jour à la main, les appelle encore ; un bump devrait
-- les DROPer. Lecture : colonnes de business_config (policy auth_read).
-- Écriture : RPC étroite set_loyalty_settings_v1, même garde
-- (settings.update), mêmes codes d'erreur (22023 setting_type_invalid /
-- setting_value_invalid) et même audit setting.update (une ligne par clé
-- modifiée, catégorie 'loyalty') que set_setting_v13.
--
-- Helpers internes (aucun grant applicatif) lus par les fonctions de paiement
-- et par la conversion en avoir :
--   * _loyalty_points_per_voucher_v1() : taille d'un paquet de points ;
--   * _loyalty_redemption_value_v1(points) : valeur en IDR de N paquets.

ALTER TABLE public.business_config
  ADD COLUMN loyalty_tranche_amount NUMERIC(14,2) NOT NULL DEFAULT 50000
    CONSTRAINT business_config_loyalty_tranche_amount_positive CHECK (loyalty_tranche_amount > 0),
  ADD COLUMN loyalty_points_per_voucher INTEGER NOT NULL DEFAULT 10
    CONSTRAINT business_config_loyalty_points_per_voucher_positive CHECK (loyalty_points_per_voucher > 0),
  ADD COLUMN loyalty_voucher_value NUMERIC(14,2) NOT NULL DEFAULT 30000
    CONSTRAINT business_config_loyalty_voucher_value_positive CHECK (loyalty_voucher_value > 0);

COMMENT ON COLUMN public.business_config.loyalty_tranche_amount IS
  'ADR-064 : montant éligible (IDR, même base que orders.total) d''une tranche qui donne 1 point. Défaut 50 000.';
COMMENT ON COLUMN public.business_config.loyalty_points_per_voucher IS
  'ADR-064 : nombre de points d''un bon ; les points s''utilisent par paquets de cette taille. Défaut 10.';
COMMENT ON COLUMN public.business_config.loyalty_voucher_value IS
  'ADR-064 : valeur en IDR d''un bon (un paquet de points). Défaut 30 000.';

CREATE OR REPLACE FUNCTION public._loyalty_points_per_voucher_v1()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT loyalty_points_per_voucher FROM public.business_config WHERE id = 1;
$function$;

COMMENT ON FUNCTION public._loyalty_points_per_voucher_v1() IS
  'ADR-064 : taille d''un paquet de points (business_config.loyalty_points_per_voucher). Interne.';

CREATE OR REPLACE FUNCTION public._loyalty_redemption_value_v1(p_points integer)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_per   integer;
  v_value numeric;
BEGIN
  SELECT loyalty_points_per_voucher, loyalty_voucher_value
    INTO v_per, v_value
    FROM public.business_config WHERE id = 1;
  -- Les appelants refusent déjà un nombre qui n'est pas un multiple ; la garde
  -- reste ici pour qu'aucun appel ne convertisse un paquet incomplet.
  IF p_points IS NULL OR p_points < 0 OR p_points % v_per <> 0 THEN
    RAISE EXCEPTION 'Points must be a multiple of %', v_per USING ERRCODE = 'check_violation';
  END IF;
  RETURN (p_points / v_per)::numeric * v_value;
END
$function$;

COMMENT ON FUNCTION public._loyalty_redemption_value_v1(integer) IS
  'ADR-064 : valeur en IDR de p_points (multiple de loyalty_points_per_voucher) = paquets × loyalty_voucher_value. Interne.';

CREATE OR REPLACE FUNCTION public.set_loyalty_settings_v1(
  p_tranche_amount     numeric,
  p_points_per_voucher integer,
  p_voucher_value      numeric
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_actor_id UUID;
  v_old      business_config%ROWTYPE;
  v_key      text;
  v_before   jsonb;
  v_after    jsonb;
BEGIN
  IF NOT has_permission(auth.uid(), 'settings.update') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_actor_id
    FROM user_profiles
    WHERE auth_user_id = auth.uid() AND deleted_at IS NULL
    LIMIT 1;

  IF p_tranche_amount IS NULL OR p_points_per_voucher IS NULL OR p_voucher_value IS NULL THEN
    RAISE EXCEPTION 'setting_type_invalid' USING ERRCODE = '22023',
      DETAIL = 'loyalty settings expect three numbers';
  END IF;
  IF p_tranche_amount <> floor(p_tranche_amount) OR p_tranche_amount < 1000 OR p_tranche_amount > 100000000 THEN
    RAISE EXCEPTION 'setting_value_invalid' USING ERRCODE = '22023',
      DETAIL = 'loyalty_tranche_amount must be a whole IDR amount in [1000, 100000000]';
  END IF;
  IF p_points_per_voucher < 1 OR p_points_per_voucher > 1000 THEN
    RAISE EXCEPTION 'setting_value_invalid' USING ERRCODE = '22023',
      DETAIL = 'loyalty_points_per_voucher must be an integer in [1, 1000]';
  END IF;
  IF p_voucher_value <> floor(p_voucher_value) OR p_voucher_value < 1000 OR p_voucher_value > 100000000 THEN
    RAISE EXCEPTION 'setting_value_invalid' USING ERRCODE = '22023',
      DETAIL = 'loyalty_voucher_value must be a whole IDR amount in [1000, 100000000]';
  END IF;

  SELECT * INTO v_old FROM business_config WHERE id = 1 FOR UPDATE;

  UPDATE business_config
     SET loyalty_tranche_amount     = p_tranche_amount,
         loyalty_points_per_voucher = p_points_per_voucher,
         loyalty_voucher_value      = p_voucher_value,
         updated_at                 = now()
   WHERE id = 1;

  v_before := jsonb_build_object(
    'loyalty_tranche_amount',     v_old.loyalty_tranche_amount,
    'loyalty_points_per_voucher', v_old.loyalty_points_per_voucher,
    'loyalty_voucher_value',      v_old.loyalty_voucher_value);
  v_after := jsonb_build_object(
    'loyalty_tranche_amount',     p_tranche_amount,
    'loyalty_points_per_voucher', p_points_per_voucher,
    'loyalty_voucher_value',      p_voucher_value);

  -- Même forme d'audit que set_setting_v13 : une ligne par clé modifiée.
  FOREACH v_key IN ARRAY ARRAY['loyalty_tranche_amount', 'loyalty_points_per_voucher', 'loyalty_voucher_value'] LOOP
    IF (v_before->v_key) IS DISTINCT FROM (v_after->v_key) THEN
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
        VALUES (v_actor_id, 'setting.update', 'setting', NULL,
          jsonb_build_object(
            'key',      v_key,
            'category', 'loyalty',
            'old',      COALESCE(v_before->v_key, 'null'::jsonb),
            'new',      v_after->v_key));
    END IF;
  END LOOP;

  RETURN v_after;
END;
$function$;

COMMENT ON FUNCTION public.set_loyalty_settings_v1(numeric, integer, numeric) IS
  'ADR-064 : écrit les trois réglages de fidélité. Même garde (settings.update), mêmes codes d''erreur et même audit setting.update (catégorie loyalty) que set_setting_v13.';

REVOKE EXECUTE ON FUNCTION public._loyalty_points_per_voucher_v1() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._loyalty_redemption_value_v1(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._loyalty_points_per_voucher_v1() TO service_role;
GRANT EXECUTE ON FUNCTION public._loyalty_redemption_value_v1(integer) TO service_role;

REVOKE EXECUTE ON FUNCTION public.set_loyalty_settings_v1(numeric, integer, numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_loyalty_settings_v1(numeric, integer, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_loyalty_settings_v1(numeric, integer, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_loyalty_settings_v1(numeric, integer, numeric) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
