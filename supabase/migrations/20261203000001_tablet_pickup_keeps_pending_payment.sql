-- Une commande tablette reprise en caisse reste `pending_payment`.
--
-- Décision de Mamat du 2026-12-03 (point OUVERT de la synthèse, § 6.2) : la
-- reprise d'une commande de tablette ne la remet plus en `draft`. ADR-022
-- réserve `draft` à ce qui ne doit pas exister en base ; une commande partie en
-- cuisine et numérotée est une commande.
--
-- Le statut servait aussi de verrou « déjà reprise ». Le verrou devient la
-- session : une commande tablette naît sans `session_id`
-- (create_tablet_order_v12) ; la reprise pose la session de la caisse.
--   tablette + pending_payment + session_id NULL     = en attente de reprise ;
--   tablette + pending_payment + session_id NOT NULL = reprise par une caisse.
--
-- Fonctions remplacées (versionnement monotone, ancienne version supprimée) :
--   pickup_tablet_order                   -> pickup_tablet_order_v2
--   fire_counter_order_v12                -> fire_counter_order_v13
--   hold_fired_order_v3 / v4              -> hold_fired_order_v5
--   reopen_held_order_v10                 -> reopen_held_order_v11
--   stock_private.pay_existing_order_v23  -> stock_private.pay_existing_order_v24
--   pay_existing_order_v25                -> pay_existing_order_v26 (appelle v24)
--   pos_deferred_private.finalize_order_v3 -> pos_deferred_private.finalize_order_v4
--   defer_pos_order_v5                    -> defer_pos_order_v6 (appelle v4)
-- L'ardoise d'une commande tablette (pay_existing, branche outstanding) reste
-- elle aussi `pending_payment`.
--
-- Méthode pour les six fonctions recopiées : corps live lus, normalisés (retours
-- chariot, espaces de fin de ligne), empreinte vérifiée, substitutions comptées,
-- empreinte du résultat vérifiée. Empreintes sources identiques en dev et en
-- production le 2026-12-03.
--
-- hold_fired_order : la dev porte une v4 qu'aucune migration du dépôt ne crée
-- (écart constaté le 2026-12-03 ; la production porte la v3, et les tests pgTAP
-- de master appellent la v4). La v5 part du corps live de la v4 dev, que ces
-- tests décrivent : contrôle de session ouverte, totaux d'une ardoise non
-- recalculés.
--
-- Données : les commandes tablette ouvertes laissées en `draft` par l'ancienne
-- reprise passent en `pending_payment`. Les ardoises tablette (outstanding_at
-- posé) restent en `draft` : la garde d'ardoise interdit leur changement de
-- statut hors règlement, et un changement de statut invaliderait la
-- publication de leur journée (invalidate_business_day_release_v1). Toutes les
-- fonctions d'ardoise acceptent les deux statuts ; elles quittent `draft` à
-- leur règlement.

DO $mig$
DECLARE
  r      record;
  v_src  text;
  v_new  text;
  v_n    int;
  i      int;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('public', 'fire_counter_order_v12', 'fire_counter_order_v13',
       'c2a0a15420f255a445fb90b5bc84e2e7', '207b4fe6db28560dfa0014df37ef22fc',
       ARRAY[
         ['OR (o.created_via = ''tablet'' AND o.status = ''draft''))',
          'OR (o.created_via = ''tablet'' AND o.status = ''pending_payment''))']
       ]),
      ('stock_private', 'pay_existing_order_v23', 'pay_existing_order_v24',
       '089e6d3040fe8d311e9fb066b9c09023', '1f7f75b0f743411a64724b4e9eece2a9',
       ARRAY[
         ['OR (v_order.status = ''pending_payment'' AND v_order.created_via = ''pos'')) THEN',
          'OR (v_order.status = ''pending_payment'' AND (v_order.created_via = ''pos'' OR (v_order.created_via = ''tablet'' AND v_order.session_id IS NOT NULL)))) THEN'],
         ['status=CASE WHEN created_via=''tablet'' THEN ''draft''::order_status ELSE ''pending_payment''::order_status END',
          'status=''pending_payment''::order_status']
       ]),
      ('pos_deferred_private', 'finalize_order_v3', 'finalize_order_v4',
       'f7f09388347872cd738faa1797dc69d3', '844bcb67d12583617477012e6d19a57a',
       ARRAY[
         ['OR (v_order.status = ''pending_payment'' AND v_order.created_via = ''pos'')) THEN',
          'OR (v_order.status = ''pending_payment'' AND (v_order.created_via = ''pos'' OR (v_order.created_via = ''tablet'' AND v_order.session_id IS NOT NULL)))) THEN']
       ]),
      ('public', 'pay_existing_order_v25', 'pay_existing_order_v26',
       '528830216a9e9a6a452f035d11fa99be', '2ea79cab5a283fcdaa17ed39e58be297',
       ARRAY[
         ['stock_private.pay_existing_order_v23(', 'stock_private.pay_existing_order_v24(']
       ]),
      ('public', 'defer_pos_order_v5', 'defer_pos_order_v6',
       '689206791166aaaf13821eba42c7ca2c', 'abade49d356cd66061396d6513fd7ecf',
       ARRAY[
         ['pos_deferred_private.finalize_order_v3(', 'pos_deferred_private.finalize_order_v4(']
       ]),
      ('public', 'reopen_held_order_v10', 'reopen_held_order_v11',
       'a25f3572c42af395bac817e8e8809053', 'e019f08c41ea8c17c7abfc7577601fb1',
       ARRAY[
         ['OR (status = ''draft'' AND created_via = ''tablet'' AND sent_to_kitchen_at IS NOT NULL))',
          'OR (status = ''pending_payment'' AND created_via = ''tablet'' AND session_id IS NOT NULL AND sent_to_kitchen_at IS NOT NULL))']
       ])
    ) AS t(schema_name, fn_old, fn_new, src_md5, new_md5, reps)
  LOOP
    SELECT regexp_replace(replace(pg_get_functiondef(p.oid), E'\r', ''), '[ \t]+\n', E'\n', 'g')
      INTO v_src
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = r.schema_name AND p.proname = r.fn_old;
    IF v_src IS NULL THEN
      RAISE EXCEPTION 'tablet_pickup: %.% not found', r.schema_name, r.fn_old;
    END IF;
    IF md5(v_src) <> r.src_md5 THEN
      RAISE EXCEPTION 'tablet_pickup: %.% live body drifted (md5 %, expected %)',
        r.schema_name, r.fn_old, md5(v_src), r.src_md5;
    END IF;

    v_new := v_src;
    v_n := (length(v_new) - length(replace(v_new, 'FUNCTION ' || r.schema_name || '.' || r.fn_old || '(', '')))
           / length('FUNCTION ' || r.schema_name || '.' || r.fn_old || '(');
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'tablet_pickup: %.% header expects 1 occurrence, found %', r.schema_name, r.fn_old, v_n;
    END IF;
    v_new := replace(v_new, 'FUNCTION ' || r.schema_name || '.' || r.fn_old || '(',
                            'FUNCTION ' || r.schema_name || '.' || r.fn_new || '(');

    FOR i IN 1 .. array_length(r.reps, 1) LOOP
      v_n := (length(v_new) - length(replace(v_new, r.reps[i][1], ''))) / length(r.reps[i][1]);
      IF v_n <> 1 THEN
        RAISE EXCEPTION 'tablet_pickup: %.% substitution % expects 1 occurrence, found %',
          r.schema_name, r.fn_old, i, v_n;
      END IF;
      v_new := replace(v_new, r.reps[i][1], r.reps[i][2]);
    END LOOP;

    IF md5(v_new) <> r.new_md5 THEN
      RAISE EXCEPTION 'tablet_pickup: %.% result md5 %, expected %',
        r.schema_name, r.fn_new, md5(v_new), r.new_md5;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$mig$;

-- Reprise d'une commande tablette : pose la session de la caisse, garde le statut.
CREATE OR REPLACE FUNCTION public.pickup_tablet_order_v2(p_order_id uuid, p_session_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(v_uid, 'payments.process') THEN
    RAISE EXCEPTION 'Permission denied: payments.process' USING ERRCODE = 'P0003';
  END IF;

  -- Verrou partagé : une clôture ne passe pas devant une reprise en vol.
  PERFORM id FROM pos_sessions WHERE id = p_session_id AND status = 'open' FOR SHARE;
  IF p_session_id IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'no_open_shift' USING ERRCODE = 'P0001';
  END IF;

  -- La session vide est le verrou « pas encore reprise ». Le statut ne change pas.
  UPDATE orders
     SET session_id = p_session_id,
         updated_at = now()
   WHERE id = p_order_id
     AND status = 'pending_payment'
     AND created_via = 'tablet'
     AND session_id IS NULL
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Order already picked up or not pending_payment' USING ERRCODE = 'P0012';
  END IF;

  RETURN v_row;
END $function$;

COMMENT ON FUNCTION public.pickup_tablet_order_v2(uuid, uuid) IS
  'Binds a waiting tablet order (pending_payment, no session) to the cashier shift. The status stays pending_payment. Already picked up -> P0012.';

-- Mise en attente d'une commande envoyée : corps de la v4 dev, branche tablette
-- sur la commande reprise (pending_payment + session posée).
CREATE OR REPLACE FUNCTION public.hold_fired_order_v5(p_order_id uuid, p_session_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(v_uid, 'pos.sale.create') THEN
    RAISE EXCEPTION 'Permission denied: pos.sale.create' USING ERRCODE = 'P0003';
  END IF;

  IF p_session_id IS NULL OR NOT EXISTS(SELECT 1 FROM pos_sessions WHERE id=p_session_id AND status='open') THEN
    RAISE EXCEPTION 'no_open_shift' USING ERRCODE='P0001'; END IF;
  UPDATE orders
     SET is_held = true
   WHERE id = p_order_id
     AND ((status = 'pending_payment' AND created_via = 'pos')
       OR (status = 'pending_payment' AND created_via = 'tablet'
         AND session_id IS NOT NULL AND sent_to_kitchen_at IS NOT NULL));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'fired_order_not_found_or_not_holdable' USING ERRCODE = 'P0002';
  END IF;

  -- Le montant affiche dans la liste des commandes en attente vient du
  -- depositaire unique : il exclut les lignes annulees et applique le split PB1.
  IF NOT EXISTS(SELECT 1 FROM orders WHERE id=p_order_id AND outstanding_at IS NOT NULL) THEN
    PERFORM _recalc_order_totals(p_order_id);
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (_current_profile_id(), 'order.held', 'orders', p_order_id, '{}'::jsonb);
END $function$;

-- Droits : mêmes que les versions remplacées. Aucun accès anon ni PUBLIC.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stock_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pos_deferred_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

REVOKE ALL ON FUNCTION public.pickup_tablet_order_v2(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fire_counter_order_v13(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hold_fired_order_v5(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reopen_held_order_v11(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_existing_order_v26(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.defer_pos_order_v6(uuid, uuid, uuid, uuid, integer, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION stock_private.pay_existing_order_v24(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION pos_deferred_private.finalize_order_v4(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.pickup_tablet_order_v2(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fire_counter_order_v13(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.hold_fired_order_v5(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reopen_held_order_v11(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pay_existing_order_v26(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.defer_pos_order_v6(uuid, uuid, uuid, uuid, integer, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb) TO authenticated, service_role;

-- Anciennes versions.
DROP FUNCTION IF EXISTS public.pickup_tablet_order(uuid, uuid);
DROP FUNCTION IF EXISTS public.fire_counter_order_v12(uuid, uuid, jsonb, uuid, text, order_type, uuid, boolean, text, uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.hold_fired_order_v4(uuid, uuid);
DROP FUNCTION IF EXISTS public.hold_fired_order_v3(uuid, uuid);
DROP FUNCTION IF EXISTS public.reopen_held_order_v10(uuid, uuid);
DROP FUNCTION IF EXISTS public.pay_existing_order_v25(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, uuid, boolean);
DROP FUNCTION IF EXISTS public.defer_pos_order_v5(uuid, uuid, uuid, uuid, integer, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb);
DROP FUNCTION IF EXISTS stock_private.pay_existing_order_v23(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean, boolean);
DROP FUNCTION IF EXISTS pos_deferred_private.finalize_order_v3(uuid, jsonb, uuid, integer, uuid, numeric, text, numeric, text, uuid, uuid, jsonb, jsonb, boolean);

-- Données : commandes tablette ouvertes laissées en `draft` par l'ancienne reprise.
-- Un changement de statut invalide la publication de la journée de la commande ;
-- si l'une de ces journées est publiée, la migration s'arrête plutôt que de la rouvrir.
DO $fix$
DECLARE
  v_released int;
  v_moved    int;
BEGIN
  SELECT count(*) INTO v_released
    FROM orders o
    JOIN business_day_releases b ON b.day = COALESCE(o.paid_at, o.created_at)::date
   WHERE o.created_via = 'tablet' AND o.status = 'draft'
     AND o.session_id IS NOT NULL AND o.outstanding_at IS NULL;
  IF v_released > 0 THEN
    RAISE EXCEPTION 'tablet_pickup: % open tablet draft order(s) sit on a released business day', v_released;
  END IF;

  UPDATE orders
     SET status = 'pending_payment', updated_at = now()
   WHERE created_via = 'tablet' AND status = 'draft'
     AND session_id IS NOT NULL AND outstanding_at IS NULL;
  GET DIAGNOSTICS v_moved = ROW_COUNT;
  RAISE NOTICE 'tablet_pickup: % open tablet order(s) moved from draft to pending_payment', v_moved;
END
$fix$;
