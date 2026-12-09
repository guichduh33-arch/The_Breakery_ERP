-- ADR-063 — le dernier shift du jour est celui qui ferme à l'heure limite
-- (17 h par défaut) ou plus tard.
--
-- 1. `business_config.display_count_close_cutoff` : l'heure limite, 17 h.
-- 2. `close_shift_v17` : tirée du corps LIVE de `close_shift_v16`
--    (pg_get_functiondef, identique sur dev et prod V3 le 2026-12-09),
--    normalisé (retours chariot, espaces de fin de ligne), sous garde
--    d'empreinte avant et après réécriture (précédent 20261207000017). Une
--    seule ligne change : la garde de vitrine ne joue que si l'heure de la
--    boutique (fuseau de session) a atteint l'heure limite du jour métier
--    d'ouverture du shift. Les autres conditions de l'ADR-058 restent.
-- 3. `close_shift_v16` devient un relais vers la v17 : la caisse installée
--    l'appelle encore, aucune réinstallation n'est nécessaire. Les relais
--    plus anciens (v15, v13, v10) passent par elle.

ALTER TABLE public.business_config
  ADD COLUMN display_count_close_cutoff time NOT NULL DEFAULT '17:00';
COMMENT ON COLUMN public.business_config.display_count_close_cutoff IS
  'ADR-063 : heure de la boutique à partir de laquelle la clôture du dernier shift attend le comptage de vitrine.';

CREATE OR REPLACE FUNCTION pg_temp.adr063_rewrite(p_src text)
 RETURNS text
 LANGUAGE plpgsql
AS $fn$
DECLARE
  v_new text := p_src;
  v_head_old text := 'CREATE OR REPLACE FUNCTION public.close_shift_v16(';
  v_head_new text := 'CREATE FUNCTION public.close_shift_v17(';
  v_old text := E'    IF NOT EXISTS (SELECT 1 FROM pos_sessions s WHERE s.status = ''open'' AND s.id <> p_session_id)\n';
  v_rep text;
BEGIN
  v_rep := E'    /* ADR-063 : seule une clôture faite à l''heure limite ou après, le jour\n'
    || E'       métier d''ouverture du shift ou plus tard, attend le comptage. */\n'
    || E'    IF LOCALTIMESTAMP >= (SELECT s.opened_at::date FROM pos_sessions s WHERE s.id = p_session_id)\n'
    || E'         + COALESCE((SELECT c.display_count_close_cutoff FROM business_config c LIMIT 1), TIME ''17:00'')\n'
    || E'       AND NOT EXISTS (SELECT 1 FROM pos_sessions s WHERE s.status = ''open'' AND s.id <> p_session_id)\n';
  IF position(v_head_old IN v_new) <> 1 THEN
    RAISE EXCEPTION 'adr063: close_shift_v16 header not found';
  END IF;
  v_new := v_head_new || substr(v_new, length(v_head_old) + 1);
  IF (length(v_new) - length(replace(v_new, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'adr063: anchor expects 1 occurrence';
  END IF;
  RETURN replace(v_new, v_old, v_rep);
END
$fn$;

DO $mig$
DECLARE
  v_sig text := 'public.close_shift_v16(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)';
  v_src text;
  v_new text;
BEGIN
  v_src := regexp_replace(replace(pg_get_functiondef(v_sig::regprocedure), E'\r', ''),
                          '[ \t]+\n', E'\n', 'g');
  IF md5(v_src) <> '92817e9a88e1fc58462858a3f958e564' THEN
    RAISE EXCEPTION 'adr063: % live body drifted (md5 %)', v_sig, md5(v_src);
  END IF;
  v_new := pg_temp.adr063_rewrite(v_src);
  IF md5(v_new) <> '9162fe94a6568ff09e703134b79613b0' THEN
    RAISE EXCEPTION 'adr063: rewrite drifted (md5 %)', md5(v_new);
  END IF;
  EXECUTE v_new;
END
$mig$;

DROP FUNCTION pg_temp.adr063_rewrite(text);

REVOKE ALL ON FUNCTION public.close_shift_v17(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_shift_v17(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_shift_v17(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.close_shift_v16(p_session_id uuid, p_counted_cash numeric, p_notes text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid, p_approver_id uuid DEFAULT NULL::uuid, p_manager_pin text DEFAULT NULL::text, p_counted_qris numeric DEFAULT NULL::numeric, p_counted_card numeric DEFAULT NULL::numeric, p_denominations jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.close_shift_v17(p_session_id, p_counted_cash, p_notes, p_idempotency_key, p_approver_id, p_manager_pin,
    p_counted_qris, p_counted_card, p_denominations);
$function$;
COMMENT ON FUNCTION public.close_shift_v16(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) IS
  'ADR-063 : relais vers close_shift_v17 (heure limite du comptage de vitrine) pour la caisse installée.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
