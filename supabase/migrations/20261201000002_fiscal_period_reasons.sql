-- ADR-052, décisions 4 et 5 (évolution F9-04 de l'audit Finance du 2026-11-30) :
-- un motif est obligatoire pour verrouiller une période et pour la rouvrir.
-- La clôture simple du mois reste sans motif.
--
-- 1. `fiscal_periods.lock_reason` garde le motif du verrouillage. Les périodes
--    verrouillées avant cette migration n'en ont pas (NULL).
-- 2. `close_fiscal_period_v3` : corps live de la v2 relu le 2026-12-01, plus
--    `p_reason` exigé quand `p_lock` est vrai. Le motif est contrôlé avant le
--    PIN (une saisie incomplète ne consomme pas d'essai) ; le PIN reste vérifié
--    avant toute lecture de `fiscal_periods`.
-- 3. `reopen_fiscal_period_v2` : corps live de la v1 relu le 2026-12-01, motif
--    devenu obligatoire. Les limites ne changent pas : propriétaire seul,
--    jamais une période verrouillée, jamais un exercice clôturé.
--
-- Chaque nouvelle version retire l'ancienne (versionnement monotone,
-- AGENTS.md). En production, ce fichier ne se rejoue PAS tel quel : le
-- back-office publié appelle encore les anciennes versions. Appliquer d'abord
-- le fichier sans ses deux `DROP FUNCTION`, publier le back-office, puis
-- retirer les deux anciennes versions par un geste ciblé.

ALTER TABLE public.fiscal_periods
  ADD COLUMN IF NOT EXISTS lock_reason text
  CONSTRAINT fiscal_periods_lock_reason_length
    CHECK (lock_reason IS NULL OR length(btrim(lock_reason)) BETWEEN 3 AND 500);

COMMENT ON COLUMN public.fiscal_periods.lock_reason IS
  'ADR-052 : motif du verrouillage, obligatoire depuis close_fiscal_period_v3. NULL pour les verrouillages antérieurs.';

-- ── close_fiscal_period_v3 ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.close_fiscal_period_v3(
  p_period_id   uuid,
  p_manager_pin text,
  p_lock        boolean DEFAULT false,
  p_reason      text    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     UUID := auth.uid();
  v_profile UUID;
  v_period  RECORD;
  v_new_status TEXT;
  v_reason  TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'period_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(p_lock, false) AND (v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT id INTO v_profile FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  IF NOT public.has_permission(v_uid, 'accounting.period.close') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  SELECT * INTO v_period FROM fiscal_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'period_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_period.status = 'locked' THEN
    RAISE EXCEPTION 'period_already_locked' USING ERRCODE = 'P0003';
  END IF;
  IF v_period.status = 'closed' AND NOT p_lock THEN
    RAISE EXCEPTION 'period_already_closed' USING ERRCODE = 'P0003';
  END IF;

  v_new_status := CASE WHEN p_lock THEN 'locked' ELSE 'closed' END;

  IF p_lock THEN
    UPDATE fiscal_periods
      SET status = v_new_status,
          locked_by = v_profile,
          locked_at = now(),
          lock_reason = v_reason
      WHERE id = p_period_id;
  ELSE
    UPDATE fiscal_periods
      SET status = v_new_status,
          closed_by = v_profile,
          closed_at = now()
      WHERE id = p_period_id;
  END IF;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES (
    'accounting.period.closed',
    'fiscal_periods',
    p_period_id,
    jsonb_build_object(
      'period_start', v_period.period_start,
      'period_end',   v_period.period_end,
      'old_status',   v_period.status,
      'new_status',   v_new_status
    ) || CASE WHEN p_lock THEN jsonb_build_object('reason', v_reason) ELSE '{}'::jsonb END,
    v_profile
  );

  RETURN jsonb_build_object(
    'period_id',    p_period_id,
    'period_start', v_period.period_start,
    'period_end',   v_period.period_end,
    'new_status',   v_new_status,
    'closed_at',    now()
  );
END;
$function$;

COMMENT ON FUNCTION public.close_fiscal_period_v3(uuid, text, boolean, text) IS
  'ADR-052 : clôture (sans motif) ou verrouillage (motif obligatoire) d''une période, sous accounting.period.close et PIN.';

REVOKE ALL ON FUNCTION public.close_fiscal_period_v3(uuid, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_fiscal_period_v3(uuid, text, boolean, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_fiscal_period_v3(uuid, text, boolean, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.close_fiscal_period_v2(uuid, text, boolean);

-- ── reopen_fiscal_period_v2 ─────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.reopen_fiscal_period_v2(
  p_period_id   uuid,
  p_manager_pin text,
  p_reason      text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     UUID := auth.uid();
  v_profile UUID;
  v_period  RECORD;
  v_reason  TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'period_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;
  IF v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT id INTO v_profile FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  IF NOT public.is_business_owner_v1() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  SELECT * INTO v_period FROM fiscal_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'period_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_period.status = 'locked' THEN
    RAISE EXCEPTION 'period_locked_irreversible' USING ERRCODE = 'P0003';
  END IF;
  IF v_period.status <> 'closed' THEN
    RAISE EXCEPTION 'period_not_closed' USING ERRCODE = 'P0003';
  END IF;

  IF EXISTS (SELECT 1 FROM journal_entries
              WHERE reference_type = 'year_close'
                AND entry_date = make_date(EXTRACT(YEAR FROM v_period.period_end)::int, 12, 31)
                AND status IN ('posted','locked')) THEN
    RAISE EXCEPTION 'fiscal_year_already_closed' USING ERRCODE = 'P0003';
  END IF;

  UPDATE fiscal_periods
     SET status = 'open',
         closed_by = NULL,
         closed_at = NULL
   WHERE id = p_period_id;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES (
    'accounting.period.reopened',
    'fiscal_periods',
    p_period_id,
    jsonb_build_object(
      'period_start',       v_period.period_start,
      'period_end',         v_period.period_end,
      'old_status',         v_period.status,
      'new_status',         'open',
      'previous_closed_by', v_period.closed_by,
      'previous_closed_at', v_period.closed_at,
      'reason',             v_reason
    ),
    v_profile
  );

  RETURN jsonb_build_object(
    'period_id',    p_period_id,
    'period_start', v_period.period_start,
    'period_end',   v_period.period_end,
    'new_status',   'open',
    'reopened_at',  now()
  );
END;
$function$;

COMMENT ON FUNCTION public.reopen_fiscal_period_v2(uuid, text, text) IS
  'ADR-052 : réouverture d''une période close par le propriétaire, sous PIN, motif obligatoire.';

REVOKE ALL ON FUNCTION public.reopen_fiscal_period_v2(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reopen_fiscal_period_v2(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.reopen_fiscal_period_v2(uuid, text, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.reopen_fiscal_period_v1(uuid, text, text);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
