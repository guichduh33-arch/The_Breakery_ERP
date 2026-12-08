-- ADR-058, lot L1b, spécification 058x sections 6.8, 8, 10 et 11 — clôture
-- gardée, approbation sans refus de vitrine, ajustement réservé au
-- propriétaire.
--
-- Trois nouvelles versions, chacune tirée du corps LIVE de la version
-- courante (pg_get_functiondef, dev V3, 2026-12-07), normalisé (retours
-- chariot, espaces de fin de ligne), sous garde d'empreinte avant et après
-- réécriture (précédents 20261114000004, 20261207000006) :
--
-- 1. `close_shift_v16` : la garde de vitrine (section 8) est insérée juste
--    après le retour idempotent d'un shift déjà fermé, avant toute autre
--    vérification ou écriture. Elle joue si l'interrupteur
--    `display_count_blocks_close` est allumé (sous un verrou consultatif
--    commun, pour que deux clôtures simultanées ne passent pas toutes deux),
--    qu'aucune autre ligne
--    `pos_sessions` n'est `open` (tous terminaux, `terminal_id` NULL compris),
--    qu'au moins un produit de vitrine actif est `required`, et que le
--    comptage du jour métier (date de `opened_at` du shift, fuseau de
--    session) n'existe pas ou n'est pas complet : `display_count_required`.
--    Un shift rouvert (famille `undo_shift_close`) se referme avec le
--    comptage déjà envoyé. `close_shift_v15` devient un relais vers la v16 ;
--    les relais `close_shift_v13` et `close_shift_v10` passent par elle.
-- 2. `approve_stock_declaration_v5` : ne refuse plus
--    `insufficient_display_stock` (vitrine négative permise, section 3) ;
--    `approve_stock_declaration_v4` devient un relais.
-- 3. `adjust_display_stock_v7` : propriétaire seulement (famille
--    `is_business_owner`, décision 4) au lieu de `display.manage` ;
--    `adjust_display_stock_v6` devient un relais, donc réservé au
--    propriétaire aussi (section 10).

CREATE OR REPLACE FUNCTION pg_temp.adr058_l1b_rewrite(p_src text, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
AS $fn$
DECLARE
  v_new text := p_src;
  v_old text;
  v_rep text;
  v_head_old text;
  v_head_new text;
BEGIN
  IF p_kind = 'approve' THEN
    v_head_old := 'CREATE OR REPLACE FUNCTION public.approve_stock_declaration_v4(';
    v_head_new := 'CREATE FUNCTION public.approve_stock_declaration_v5(';
    v_old := E'IF v_display+v_delta<0 THEN RAISE EXCEPTION ''insufficient_display_stock''; END IF;\n';
    v_rep := E'/* ADR-058 : la vitrine peut devenir négative, l''approbation ne refuse plus. */\n';
  ELSIF p_kind = 'adjust' THEN
    v_head_old := 'CREATE OR REPLACE FUNCTION public.adjust_display_stock_v6(';
    v_head_new := 'CREATE FUNCTION public.adjust_display_stock_v7(';
    v_old := 'IF v_uid IS NULL OR NOT has_permission(v_uid,''display.manage'') THEN';
    v_rep := 'IF v_uid IS NULL OR NOT is_business_owner_v1() THEN /* ADR-058 : propriétaire seulement. */';
  ELSIF p_kind = 'close' THEN
    v_head_old := 'CREATE OR REPLACE FUNCTION public.close_shift_v15(';
    v_head_new := 'CREATE FUNCTION public.close_shift_v16(';
    v_old := E'      ''idempotent_replay'', TRUE\n    );\n  END IF;\n';
    v_rep := v_old || E'  /* ADR-058 (spécification 058x, section 8) : le dernier shift ouvert, tous\n'
      || E'     terminaux, ne se ferme pas sans comptage de vitrine complet du jour métier\n'
      || E'     (date d''ouverture du shift), quand l''interrupteur est allumé. */\n'
      || E'  IF stock_private.display_count_active_v1() THEN\n'
      || E'    /* Deux clôtures simultanées ne se croient pas chacune « pas la dernière ». */\n'
      || E'    PERFORM pg_advisory_xact_lock(hashtextextended(''display-close-guard'', 0));\n'
      || E'    IF NOT EXISTS (SELECT 1 FROM pos_sessions s WHERE s.status = ''open'' AND s.id <> p_session_id)\n'
      || E'       AND EXISTS (SELECT 1 FROM products p WHERE p.is_display_item AND p.deleted_at IS NULL\n'
      || E'                     AND COALESCE(p.is_active, true) AND p.display_count_mode = ''required'')\n'
      || E'       AND NOT stock_private.display_day_count_complete_v1(\n'
      || E'             (SELECT s.opened_at::date FROM pos_sessions s WHERE s.id = p_session_id)) THEN\n'
      || E'      RAISE EXCEPTION ''display_count_required'' USING ERRCODE = ''P0001'',\n'
      || E'        HINT = ''Submit the display count and its remarks before closing the last shift'';\n'
      || E'    END IF;\n'
      || E'  END IF;\n';
  ELSE
    RAISE EXCEPTION 'adr058: unknown rewrite kind %', p_kind;
  END IF;
  IF position(v_head_old IN v_new) <> 1 THEN
    RAISE EXCEPTION 'adr058: % header not found', p_kind;
  END IF;
  v_new := v_head_new || substr(v_new, length(v_head_old) + 1);
  IF (length(v_new) - length(replace(v_new, v_old, ''))) / length(v_old) <> 1 THEN
    RAISE EXCEPTION 'adr058: % anchor expects 1 occurrence', p_kind;
  END IF;
  RETURN replace(v_new, v_old, v_rep);
END
$fn$;

DO $mig$
DECLARE
  r     record;
  v_src text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('public.approve_stock_declaration_v4(uuid)', 'approve',
       'c72c0f9d9b1e5476c06749031454e72b', 'c3f4d781e2008563cf6fdd9a36bcd76f'),
      ('public.adjust_display_stock_v6(uuid,numeric,text,uuid)', 'adjust',
       '292cef573529b1f2bb42a0166d3589e4', 'c504c8ad7ca82dcec859218684be7802'),
      ('public.close_shift_v15(uuid,numeric,text,uuid,uuid,text,numeric,numeric,jsonb)', 'close',
       '08ba550052cbc95da17f4022b76117d6', 'd22261996a0227862eb37ecde6ab861e')
    ) AS t(sig, kind, src_md5, new_md5)
  LOOP
    v_src := regexp_replace(replace(pg_get_functiondef(r.sig::regprocedure), E'\r', ''),
                            '[ \t]+\n', E'\n', 'g');
    IF md5(v_src) <> r.src_md5 THEN
      RAISE EXCEPTION 'adr058: % live body drifted (md5 %, expected %)', r.sig, md5(v_src), r.src_md5;
    END IF;
    v_new := pg_temp.adr058_l1b_rewrite(v_src, r.kind);
    IF md5(v_new) <> r.new_md5 THEN
      RAISE EXCEPTION 'adr058: % rewrite drifted (md5 %, expected %)', r.sig, md5(v_new), r.new_md5;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$mig$;

DROP FUNCTION pg_temp.adr058_l1b_rewrite(text, text);

REVOKE ALL ON FUNCTION public.approve_stock_declaration_v5(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_stock_declaration_v5(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_stock_declaration_v5(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.adjust_display_stock_v7(uuid, numeric, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_display_stock_v7(uuid, numeric, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.adjust_display_stock_v7(uuid, numeric, text, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.close_shift_v16(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.close_shift_v16(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.close_shift_v16(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.approve_stock_declaration_v4(p_declaration_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.approve_stock_declaration_v5(p_declaration_id)
$function$;

COMMENT ON FUNCTION public.approve_stock_declaration_v4(uuid) IS
  'ADR-058 : relais vers approve_stock_declaration_v5, retiré au lot L5.';

CREATE OR REPLACE FUNCTION public.adjust_display_stock_v6(p_product_id uuid, p_new_qty numeric, p_reason text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.adjust_display_stock_v7(p_product_id, p_new_qty, p_reason, p_idempotency_key)
$function$;

COMMENT ON FUNCTION public.adjust_display_stock_v6(uuid, numeric, text, uuid) IS
  'ADR-058 : relais vers adjust_display_stock_v7 (propriétaire seulement), retiré au lot L5.';

CREATE OR REPLACE FUNCTION public.close_shift_v15(p_session_id uuid, p_counted_cash numeric, p_notes text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid, p_approver_id uuid DEFAULT NULL::uuid, p_manager_pin text DEFAULT NULL::text, p_counted_qris numeric DEFAULT NULL::numeric, p_counted_card numeric DEFAULT NULL::numeric, p_denominations jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT public.close_shift_v16(p_session_id, p_counted_cash, p_notes, p_idempotency_key, p_approver_id, p_manager_pin,
    p_counted_qris, p_counted_card, p_denominations);
$function$;

COMMENT ON FUNCTION public.close_shift_v15(uuid, numeric, text, uuid, uuid, text, numeric, numeric, jsonb) IS
  'ADR-058 : relais vers close_shift_v16 (garde de vitrine), retiré au lot L5.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
