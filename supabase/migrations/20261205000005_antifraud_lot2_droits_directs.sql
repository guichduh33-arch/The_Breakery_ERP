-- Lot antifraude 2 (audit du 2026-12-05) : droits directs de la base.
--
-- Aucun de ces gestes ne passe par une RPC ; tous sont joignables par PostgREST
-- avec un JWT d'employé. Aucune application n'en dépend (recherche dans apps/,
-- packages/ et supabase/functions : seules des RPC SECURITY DEFINER écrivent).
--
-- 1. user_profiles : un ADMIN (users.create) pouvait insérer un profil
--    SUPER_ADMIN avec un pin_hash choisi, sans audit, et l'employer comme PIN
--    manager. create_user (definer, gardée, auditée) reste la seule voie.
-- 2. products : prix de vente, prix de gros, suppression douce et activation
--    modifiables en PATCH direct sans ligne d'audit. update_product (definer,
--    auditée) reste la voie. Les autres colonnes gardent leur grant : des
--    déclencheurs invoker les écrivent.
-- 3. next_journal_entry_number : consommable par tout employé (trous dans la
--    numérotation des écritures). Tous ses appelants sont SECURITY DEFINER.
-- 4. inventory_count_items : la lecture directe montrait l'attendu et l'écart
--    d'un comptage en cours à tout détenteur de reports.inventory.read, ce qui
--    défait le comptage à l'aveugle (ADR-038, maintenu par ADR-039). L'attendu
--    redevient réservé au propriétaire tant que le comptage n'est pas clos.
-- 5. TRUNCATE et TRIGGER : aucun usage légitime pour authenticated ou anon.
--    Écritures directes sur orders, order_items et journal_entry_sequences :
--    aucune policy permissive ne les autorise ; le grant est retiré en défense.
-- 6. Verrouillage PIN des RPC : record_pin_failure_v1 codait 5 échecs et
--    15 minutes en dur. La v2 lit pin_max_failed et pin_lockout_minutes comme
--    le chemin de connexion (verify_login_pin_v1).

-- 1. ----------------------------------------------------------------------
DROP POLICY IF EXISTS perm_create ON public.user_profiles;
REVOKE INSERT, DELETE, TRUNCATE, TRIGGER ON public.user_profiles FROM authenticated, anon;

-- 2. ----------------------------------------------------------------------
REVOKE UPDATE (retail_price, wholesale_price, deleted_at, is_active)
  ON public.products FROM authenticated, anon;

-- 3. ----------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.next_journal_entry_number(date) FROM PUBLIC, anon, authenticated;

-- 4. ----------------------------------------------------------------------
ALTER POLICY count_items_owner_only ON public.inventory_count_items
  USING (
    (SELECT public.is_business_owner_v1())
    OR (
      (SELECT public.can_view_stock_v2())
      AND EXISTS (
        SELECT 1 FROM public.inventory_counts c
         WHERE c.id = inventory_count_items.count_id
           AND c.status IN ('finalized', 'cancelled')
      )
    )
  );

-- 5. ----------------------------------------------------------------------
DO $revoke$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('REVOKE TRUNCATE, TRIGGER ON public.%I FROM authenticated, anon', r.relname);
  END LOOP;
END
$revoke$;

REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.order_items FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.journal_entry_sequences FROM authenticated, anon;

-- 6. ----------------------------------------------------------------------
CREATE FUNCTION public.record_pin_failure_v2(p_user_id uuid, p_source text DEFAULT 'ef'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_exists      BOOLEAN;
  v_new         INT;
  v_locked      BOOLEAN := false;
  v_max_failed  INT;
  v_lockout_min INT;
BEGIN
  SELECT true INTO v_exists FROM user_profiles WHERE id = p_user_id AND deleted_at IS NULL;
  IF v_exists IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  -- Même politique que verify_login_pin_v1 : réglage du propriétaire, défaut 5/15.
  SELECT COALESCE(pin_max_failed, 5), COALESCE(pin_lockout_minutes, 15)
    INTO v_max_failed, v_lockout_min FROM public.business_config WHERE id = 1;
  IF NOT FOUND THEN
    v_max_failed := 5;
    v_lockout_min := 15;
  END IF;

  UPDATE user_profiles
     SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1
   WHERE id = p_user_id
  RETURNING failed_login_attempts INTO v_new;

  IF v_new >= v_max_failed THEN
    UPDATE user_profiles SET locked_until = now() + make_interval(mins => v_lockout_min) WHERE id = p_user_id;
    v_locked := true;
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (p_user_id, 'pin.locked', 'user_profiles', p_user_id,
            jsonb_build_object('attempts', v_new, 'source', p_source,
                               'max_failed', v_max_failed, 'lockout_minutes', v_lockout_min));
  ELSE
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (p_user_id, 'pin.failed', 'user_profiles', p_user_id,
            jsonb_build_object('attempts', v_new, 'source', p_source));
  END IF;

  RETURN jsonb_build_object('ok', true, 'attempts', v_new, 'locked', v_locked);
END;
$function$;

REVOKE ALL ON FUNCTION public.record_pin_failure_v2(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_pin_failure_v2(uuid, text) TO service_role;

-- Corps live de _verify_pin_with_lockout, seul appelant de la v1 ; seul
-- l'appel change.
CREATE OR REPLACE FUNCTION public._verify_pin_with_lockout(p_user_id uuid, p_pin text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_hash    TEXT;
  v_locked  TIMESTAMPTZ;
BEGIN
  SELECT pin_hash, locked_until INTO v_hash, v_locked
    FROM user_profiles
   WHERE id = p_user_id AND deleted_at IS NULL
   FOR UPDATE;

  IF v_hash IS NULL THEN
    RETURN false;
  END IF;

  IF v_locked IS NOT NULL AND v_locked > now() THEN
    RAISE EXCEPTION 'account_locked' USING ERRCODE = 'P0004';
  END IF;

  IF v_hash = crypt(p_pin, v_hash) THEN
    UPDATE user_profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = p_user_id;
    RETURN true;
  END IF;

  PERFORM record_pin_failure_v2(p_user_id, 'rpc');
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public._verify_pin_with_lockout(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._verify_pin_with_lockout(uuid, text) TO service_role;

DROP FUNCTION public.record_pin_failure_v1(uuid, text);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
