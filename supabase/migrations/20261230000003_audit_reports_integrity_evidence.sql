-- Lecture du journal et trace des paliers de dépense (constat du 2026-12-30).
-- Corps repris du corps live, vérifié identique aux fichiers de migration.
--
-- 1. get_activity_logs : montre le compte qui a réellement transmis un geste POS
--    et son délai de réception.
-- 2. get_permission_changes : ajoute les changements de rôle d'un compte.
-- 3. set_expense_threshold : trace la valeur remplacée.

CREATE FUNCTION public.get_activity_logs_v5(p_cursor text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_actor_id uuid DEFAULT NULL::uuid, p_action text DEFAULT NULL::text, p_entity_type text DEFAULT NULL::text, p_entity_id uuid DEFAULT NULL::uuid, p_date_start text DEFAULT NULL::text, p_date_end text DEFAULT NULL::text)
 RETURNS TABLE(id text, actor_id uuid, actor_name text, action text, entity_type text, entity_id uuid, metadata jsonb, payload jsonb, created_at timestamp with time zone, source text,
   actor_role text, order_id uuid, order_number text, device_id uuid, device_label text, device_seq bigint, product_id uuid, product_name text)
 LANGUAGE plpgsql
 STABLE SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  v_tz text;
  v_lo timestamptz;
  v_hi timestamptz;
  -- Une clé JSON n'est convertie en identifiant que si elle en a la forme :
  -- une valeur libre ne doit jamais faire échouer la lecture du journal.
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  SELECT COALESCE(MAX(bc.timezone), 'Asia/Makassar') INTO v_tz
  FROM public.business_config bc WHERE bc.id = 1;
  v_lo := CASE WHEN p_date_start IS NULL THEN NULL
    ELSE p_date_start::date::timestamp AT TIME ZONE v_tz END;
  v_hi := CASE WHEN p_date_end IS NULL THEN NULL
    ELSE (p_date_end::date + 1)::timestamp AT TIME ZONE v_tz END;
  RETURN QUERY
WITH audit_page AS MATERIALIZED (
    SELECT al.id, al.actor_id, al.action, al.entity_type, al.entity_id,
      al.metadata, al.payload, al.created_at
    FROM audit_logs al
    WHERE al.created_at >= COALESCE(v_lo, '-infinity'::timestamptz)
      AND al.created_at <= COALESCE(v_hi, 'infinity'::timestamptz)
      AND (v_hi IS NULL OR al.created_at < v_hi)
      AND al.created_at <= COALESCE(split_part(p_cursor, '|', 1)::timestamptz, 'infinity'::timestamptz)
      AND (p_cursor IS NULL OR (al.created_at, 'audit:' || lpad(al.id::text, 20, '0')) <
        (split_part(p_cursor, '|', 1)::timestamptz, split_part(p_cursor, '|', 2)))
      AND (p_actor_id IS NULL OR al.actor_id = p_actor_id)
      AND (p_action IS NULL OR al.action = p_action)
      AND (p_entity_type IS NULL OR al.entity_type = p_entity_type)
      AND (p_entity_id IS NULL OR al.entity_id = p_entity_id)
    ORDER BY al.created_at DESC, 'audit:' || lpad(al.id::text, 20, '0') DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  ), pos_page AS MATERIALIZED (
    SELECT e.id, e.actor_id, e.event_type, e.order_id, e.device_id, e.device_seq,
      e.order_number_snap, e.amount, e.reason, e.session_id, e.order_item_id,
      e.recorded_at, e.synced_by, e.payload, e.occurred_at
    FROM pos_events e
    WHERE e.occurred_at >= COALESCE(v_lo, '-infinity'::timestamptz)
      AND e.occurred_at <= COALESCE(v_hi, 'infinity'::timestamptz)
      AND (v_hi IS NULL OR e.occurred_at < v_hi)
      AND e.occurred_at <= COALESCE(split_part(p_cursor, '|', 1)::timestamptz, 'infinity'::timestamptz)
      AND (p_cursor IS NULL OR (e.occurred_at, 'pos:' || e.id::text) <
        (split_part(p_cursor, '|', 1)::timestamptz, split_part(p_cursor, '|', 2)))
      AND (p_actor_id IS NULL OR e.actor_id = p_actor_id)
      AND (p_action IS NULL OR 'pos.' || e.event_type::text = p_action)
      AND (p_entity_type IS NULL OR
        CASE WHEN e.order_id IS NULL THEN 'pos_device' ELSE 'order' END = p_entity_type)
      AND (p_entity_id IS NULL OR COALESCE(e.order_id, e.device_id) = p_entity_id)
    ORDER BY e.occurred_at DESC, 'pos:' || e.id::text DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  ), unified AS (
    SELECT 'audit:' || lpad(al.id::text, 20, '0') AS id, al.actor_id,
      al.action, al.entity_type, al.entity_id, al.metadata, al.payload,
      al.created_at, 'audit'::text AS source,
      CASE WHEN al.entity_type IN ('order', 'orders') THEN al.entity_id
        WHEN (al.metadata->>'order_id') ~ v_uuid THEN (al.metadata->>'order_id')::uuid END AS order_ref,
      NULLIF(al.metadata->>'order_number', '') AS order_num,
      NULL::uuid AS device_ref, NULL::bigint AS device_seq,
      CASE WHEN al.entity_type IN ('product', 'products') THEN al.entity_id
        WHEN (al.metadata->>'product_id') ~ v_uuid THEN (al.metadata->>'product_id')::uuid END AS product_ref,
      CASE WHEN al.entity_type = 'stock_movements' THEN al.entity_id END AS movement_ref
    FROM audit_page al
    UNION ALL
    SELECT 'pos:' || e.id::text, e.actor_id, 'pos.' || e.event_type::text,
      CASE WHEN e.order_id IS NULL THEN 'pos_device' ELSE 'order' END,
      COALESCE(e.order_id, e.device_id),
      jsonb_strip_nulls(jsonb_build_object(
        'order_number', e.order_number_snap, 'amount', e.amount, 'reason', e.reason,
        'device_id', e.device_id, 'session_id', e.session_id,
        'order_item_id', e.order_item_id, 'recorded_at', e.recorded_at,
        'synced_by', e.synced_by, 'source', 'client'
      )), e.payload, e.occurred_at, 'pos'::text,
      e.order_id, e.order_number_snap, e.device_id, e.device_seq,
      CASE WHEN (e.payload->>'product_id') ~ v_uuid THEN (e.payload->>'product_id')::uuid END,
      NULL::uuid
    FROM pos_page e
  ), page AS MATERIALIZED (
    SELECT u.* FROM unified u
    ORDER BY u.created_at DESC, u.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  )
  -- Jointures par clé primaire sur la page finale seulement : 200 lignes au plus.
  SELECT p.id, p.actor_id, up.full_name, p.action, p.entity_type, p.entity_id,
    -- L'auteur et l'heure d'un geste POS sont DÉCLARÉS par le terminal. Le compte
    -- qui a transmis et l'heure de réception sont posés par le serveur : leur
    -- écart se montre, il ne se refuse pas (une file hors ligne est légitime).
    CASE WHEN p.source = 'pos' THEN p.metadata || jsonb_strip_nulls(jsonb_build_object(
      'sent_by_name', CASE WHEN sender.id IS DISTINCT FROM p.actor_id THEN sender.full_name END,
      'author_mismatch', CASE WHEN sender.id IS DISTINCT FROM p.actor_id AND sender.id IS NOT NULL THEN true END,
      'sync_delay_minutes', round(extract(epoch FROM (p.metadata->>'recorded_at')::timestamptz - p.created_at) / 60)
    )) ELSE p.metadata END,
    p.payload, p.created_at, p.source,
    up.role_code, p.order_ref, COALESCE(p.order_num, o.order_number),
    p.device_ref, d.label, p.device_seq,
    COALESCE(p.product_ref, sm.product_id), pr.name
  FROM page p
  LEFT JOIN user_profiles up ON up.id = p.actor_id
  LEFT JOIN LATERAL (
    SELECT s.id, s.full_name FROM user_profiles s
    WHERE p.source = 'pos' AND s.auth_user_id = (p.metadata->>'synced_by')::uuid
    ORDER BY s.deleted_at NULLS FIRST LIMIT 1
  ) sender ON true
  LEFT JOIN orders o ON o.id = p.order_ref AND p.order_num IS NULL
  LEFT JOIN pos_devices d ON d.id = p.device_ref
  LEFT JOIN stock_movements sm ON sm.id = p.movement_ref AND p.product_ref IS NULL
  LEFT JOIN products pr ON pr.id = COALESCE(p.product_ref, sm.product_id)
  ORDER BY p.created_at DESC, p.id DESC;

END;
$function$;
COMMENT ON FUNCTION public.get_activity_logs_v5(text, integer, uuid, text, text, uuid, text, text) IS
  'Journal commun audit + POS. Pour un geste POS : compte émetteur réel si différent de l''auteur déclaré, et délai de réception.';
REVOKE ALL ON FUNCTION public.get_activity_logs_v5(text, integer, uuid, text, text, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_activity_logs_v5(text, integer, uuid, text, text, uuid, text, text) TO authenticated, service_role;
DROP FUNCTION public.get_activity_logs_v4(text, integer, uuid, text, text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.get_permission_changes_v4(p_date_start text, p_date_end text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start DATE; v_end DATE; v_tz TEXT;
  v_changes JSONB; v_count INT;
BEGIN
  IF auth.uid() IS NULL OR NOT has_permission(auth.uid(), 'reports.audit.read') THEN
    RAISE EXCEPTION 'permission denied: reports.audit.read required'
      USING ERRCODE = '42501';
  END IF;
  v_start := p_date_start::DATE;
  v_end   := p_date_end::DATE;
  IF v_end < v_start THEN
    RAISE EXCEPTION 'invalid range: end before start' USING ERRCODE = 'P0001';
  END IF;
  SELECT COALESCE(MAX(timezone), 'Asia/Makassar') INTO v_tz
    FROM business_config WHERE id = 1;

  WITH in_range AS (
    SELECT al.created_at,
           al.actor_id,
           al.action,
           -- `update_user_role` écrit son contexte dans metadata, les autres gestes
           -- dans payload : la page lit l'un ou l'autre, avec le compte visé.
           CASE WHEN al.action = 'user.role_change' THEN
             jsonb_strip_nulls(COALESCE(al.metadata, '{}'::jsonb) || jsonb_build_object(
               'role_code', al.metadata->>'new_role',
               'target_user', (SELECT t.full_name FROM user_profiles t WHERE t.id = al.entity_id)))
           ELSE al.payload END AS payload
      FROM audit_logs al
     WHERE al.action IN ('role.permission_granted', 'role.permission_revoked',
                         'role.session_timeout_changed', 'pin.locked',
                         'user.permission_override_set', 'user.permission_override_removed',
                         'role.created', 'role.deleted', 'user.role_change')
       AND ((al.created_at AT TIME ZONE v_tz))::date BETWEEN v_start AND v_end
     ORDER BY al.created_at DESC
     LIMIT 501
  )
  SELECT COALESCE(jsonb_agg(
           jsonb_build_object(
             'changed_at',      ir.created_at,
             'actor_name',      COALESCE(up.full_name, 'system'),
             'action',          ir.action,
             'role_code',       ir.payload->>'role_code',
             'permission_code', ir.payload->>'permission_code',
             'detail',          ir.payload
           ) ORDER BY ir.created_at DESC
         ), '[]'::jsonb),
         COUNT(*)
    INTO v_changes, v_count
    FROM in_range ir
    LEFT JOIN user_profiles up ON up.id = ir.actor_id;

  IF v_count > 500 THEN
    v_changes := (SELECT jsonb_agg(e) FROM (
      SELECT e FROM jsonb_array_elements(v_changes) e LIMIT 500
    ) t);
  END IF;

  RETURN jsonb_build_object(
    'period',    jsonb_build_object('start', v_start, 'end', v_end),
    'changes',   v_changes,
    'truncated', v_count > 500
  );
END;
$function$;
COMMENT ON FUNCTION public.get_permission_changes_v4(text, text) IS
  'Trace des droits : matrice, exceptions, rôles et changements de rôle d''un compte.';
REVOKE ALL ON FUNCTION public.get_permission_changes_v4(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_permission_changes_v4(text, text) TO authenticated, service_role;
DROP FUNCTION public.get_permission_changes_v3(text, text);

CREATE OR REPLACE FUNCTION public.set_expense_threshold_v5(p_threshold_id uuid DEFAULT NULL::uuid, p_category_id uuid DEFAULT NULL::uuid, p_amount_min numeric DEFAULT 0, p_amount_max numeric DEFAULT NULL::numeric, p_steps jsonb DEFAULT '[]'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_uid     UUID := auth.uid();
  v_caller_profile UUID;
  v_caller_role    TEXT;
  v_result_id      UUID;
  v_overlap        INT;
  v_step           JSONB;
  v_unknown        TEXT;
  v_approvers      INT;
  v_before         JSONB;
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: caller not authenticated'
      USING ERRCODE = '28000';
  END IF;

  IF NOT has_permission(v_caller_uid, 'expenses.thresholds.write') THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: missing permission expenses.thresholds.write'
      USING ERRCODE = '42501';
  END IF;

  SELECT id, role_code INTO v_caller_profile, v_caller_role FROM user_profiles
    WHERE auth_user_id = v_caller_uid AND deleted_at IS NULL LIMIT 1;
  IF v_caller_profile IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: no user_profile for caller' USING ERRCODE = '28000';
  END IF;

  IF jsonb_typeof(p_steps) != 'array' THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: p_steps must be a JSONB array'
      USING ERRCODE = '22023';
  END IF;

  -- ADR-055 règle 5 : un palier sans approbateur ne s'écrit que par le SUPER_ADMIN.
  IF jsonb_array_length(p_steps) = 0 AND v_caller_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: threshold_steps_required — only SUPER_ADMIN can save a bracket without approval steps'
      USING ERRCODE = '42501';
  END IF;

  FOR v_step IN SELECT jsonb_array_elements(p_steps) LOOP
    IF jsonb_typeof(v_step -> 'role_codes') != 'array'
       OR jsonb_array_length(v_step -> 'role_codes') = 0
       OR jsonb_typeof(v_step -> 'label') != 'string'
       OR length(v_step ->> 'label') = 0
    THEN
      RAISE EXCEPTION 'set_expense_threshold_v5: invalid step shape — each step needs non-empty role_codes array + non-empty label'
        USING ERRCODE = '22023';
    END IF;

    -- 4b (2026-09-09, audit finding n°5) : le rôle doit EXISTER, et l'étape doit être
    -- satisfiable par au moins un rôle porteur de `expenses.approve`.
    SELECT rc INTO v_unknown
      FROM jsonb_array_elements_text(v_step -> 'role_codes') AS rc
     WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.code = rc)
     LIMIT 1;
    IF v_unknown IS NOT NULL THEN
      RAISE EXCEPTION 'set_expense_threshold_v5: unknown role_code % in step "%"',
        v_unknown, v_step ->> 'label'
        USING ERRCODE = '22023';
    END IF;

    SELECT count(*) INTO v_approvers
      FROM jsonb_array_elements_text(v_step -> 'role_codes') AS rc
      JOIN role_permissions rp
        ON rp.role_code = rc
       AND rp.permission_code = 'expenses.approve'
       AND rp.is_granted;
    IF v_approvers = 0 THEN
      RAISE EXCEPTION 'set_expense_threshold_v5: step "%" has no role holding expenses.approve — nobody could ever approve it',
        v_step ->> 'label'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF p_amount_max IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: p_amount_max must not be NULL'
      USING ERRCODE = '22023';
  END IF;

  IF p_amount_max <= p_amount_min THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: p_amount_max must be > p_amount_min'
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*) INTO v_overlap
  FROM expense_approval_thresholds
  WHERE id IS DISTINCT FROM p_threshold_id
    AND category_id IS NOT DISTINCT FROM p_category_id
    AND p_amount_min < amount_max
    AND p_amount_max > amount_min;

  IF v_overlap > 0 THEN
    RAISE EXCEPTION 'set_expense_threshold_v5: threshold_overlap — another row covers part of [%, %) for this category',
      p_amount_min, p_amount_max
      USING ERRCODE = 'P0002';
  END IF;

  IF p_threshold_id IS NULL THEN
    INSERT INTO expense_approval_thresholds (category_id, amount_min, amount_max, steps)
    VALUES (p_category_id, p_amount_min, p_amount_max, p_steps)
    RETURNING id INTO v_result_id;
  ELSE
    -- Relu sous verrou : la trace porte la valeur réellement remplacée.
    SELECT jsonb_build_object('category_id', category_id, 'amount_min', amount_min,
             'amount_max', amount_max, 'steps', steps)
      INTO v_before
      FROM expense_approval_thresholds WHERE id = p_threshold_id FOR UPDATE;

    UPDATE expense_approval_thresholds
    SET category_id = p_category_id,
        amount_min  = p_amount_min,
        amount_max  = p_amount_max,
        steps       = p_steps
    WHERE id = p_threshold_id
    RETURNING id INTO v_result_id;

    IF v_result_id IS NULL THEN
      RAISE EXCEPTION 'set_expense_threshold_v5: threshold % not found', p_threshold_id
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
  VALUES (
    v_caller_profile,
    CASE WHEN p_threshold_id IS NULL
         THEN 'expense_threshold.created'
         ELSE 'expense_threshold.updated'
    END,
    'expense_approval_thresholds',
    v_result_id,
    jsonb_build_object(
      'category_id', p_category_id,
      'amount_min',  p_amount_min,
      'amount_max',  p_amount_max,
      'steps',       p_steps
    ),
    CASE WHEN v_before IS NOT NULL THEN jsonb_build_object(
      'before', v_before,
      'after', jsonb_build_object('category_id', p_category_id, 'amount_min', p_amount_min,
                 'amount_max', p_amount_max, 'steps', p_steps)) END
  );

  RETURN v_result_id;
END $function$;
COMMENT ON FUNCTION public.set_expense_threshold_v5(uuid, uuid, numeric, numeric, jsonb) IS
  'Crée ou modifie un palier d''approbation. ADR-055 règle 5 : un palier sans étape est réservé au SUPER_ADMIN. La trace porte avant et après.';
REVOKE ALL ON FUNCTION public.set_expense_threshold_v5(uuid, uuid, numeric, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_expense_threshold_v5(uuid, uuid, numeric, numeric, jsonb) TO authenticated, service_role;
DROP FUNCTION public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
