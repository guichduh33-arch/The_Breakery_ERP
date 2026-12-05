-- Lot antifraude 4, domaine dépenses (2026-12-05) — ADR-055 règles 4 et 5.
--
-- Règle 4 : la dépense approuvée sans étape (palier sans approbateur, aujourd'hui
--   sous 100 000 IDR) est réservée au SUPER_ADMIN. Pour les autres rôles, la
--   soumission impose une étape « Manager approval » : la dépense passe en
--   `submitted` et un autre profil l'approuve (le blocage créateur existant
--   d'approve_expense s'applique).
-- Règle 5 : un palier sans étape ne s'écrit que par un SUPER_ADMIN. Un ADMIN ne
--   peut donc ni vider les étapes d'un palier, ni en créer un vide.
--
-- Corps repris du live (pg_get_functiondef) de submit_expense_v3 et
-- set_expense_threshold_v3 ; seuls les ajouts commentés « ADR-055 » changent.

CREATE OR REPLACE FUNCTION public.submit_expense_v4(p_expense_id uuid, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_caller_uid     UUID := auth.uid();
  v_caller_profile UUID;
  v_caller_role    TEXT;
  v_expense        expenses%ROWTYPE;
  v_replay         expenses%ROWTYPE;
  v_resolved_steps JSONB;
  v_step_count     INT;
  v_je_id          UUID;
  v_forced_step    BOOLEAN := false;
BEGIN
  -- Fix 1: auth check FIRST — before idempotency replay (prevents info-disclosure to unauthenticated callers)
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'submit_expense_v4: caller not authenticated' USING ERRCODE = '28000';
  END IF;

  -- Idempotency replay: if key already used, return cached result (auth-gated above)
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_replay FROM expenses WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'expense_id',        v_replay.id,
        'status',            v_replay.status,
        'auto_approved',     v_replay.auto_approved,
        'idempotent_replay', true
      );
    END IF;
  END IF;

  SELECT id, role_code INTO v_caller_profile, v_caller_role FROM user_profiles
    WHERE auth_user_id = v_caller_uid AND deleted_at IS NULL LIMIT 1;
  IF v_caller_profile IS NULL THEN
    RAISE EXCEPTION 'submit_expense_v4: no user_profile for caller' USING ERRCODE = '28000';
  END IF;

  -- Permission gate: expenses.create (own submission) OR expenses.manage (admin override)
  IF NOT (
    has_permission(v_caller_uid, 'expenses.create')
    OR has_permission(v_caller_uid, 'expenses.manage')
  ) THEN
    RAISE EXCEPTION 'submit_expense_v4: missing permission expenses.create' USING ERRCODE = '42501';
  END IF;

  -- Lock row for atomic state transition
  SELECT * INTO v_expense FROM expenses WHERE id = p_expense_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'submit_expense_v4: expense % not found', p_expense_id USING ERRCODE = 'P0002';
  END IF;
  IF v_expense.status <> 'draft' THEN
    RAISE EXCEPTION 'submit_expense_v4: expense % is not draft (current=%)',
      p_expense_id, v_expense.status USING ERRCODE = 'P0001';
  END IF;

  -- Resolve threshold: category-specific first, then NULL (global default)
  -- Range: amount_min <= amount < amount_max
  SELECT steps INTO v_resolved_steps
  FROM expense_approval_thresholds
  WHERE (category_id = v_expense.category_id OR category_id IS NULL)
    AND v_expense.amount >= amount_min
    AND v_expense.amount <  amount_max
  ORDER BY category_id NULLS LAST
  LIMIT 1;

  IF v_resolved_steps IS NULL THEN
    RAISE EXCEPTION 'submit_expense_v4: no threshold matches amount=% category=%',
      v_expense.amount, v_expense.category_id USING ERRCODE = 'P0002';
  END IF;

  -- ADR-055 règle 4 : sans étape, seul un SUPER_ADMIN approuve d'office.
  -- Les autres rôles reçoivent une étape d'approbation par un autre profil.
  IF jsonb_array_length(v_resolved_steps) = 0 AND v_caller_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    v_resolved_steps := '[{"label":"Manager approval","role_codes":["MANAGER","ADMIN","SUPER_ADMIN"]}]'::jsonb;
    v_forced_step := true;
  END IF;

  v_step_count := jsonb_array_length(v_resolved_steps);

  IF v_step_count = 0 THEN
    -- Auto-approve path: freeze snapshot, set status=approved, emit JE
    -- Fiscal period guard (mirrors approve_expense_v1)
    PERFORM check_fiscal_period_open(v_expense.expense_date);

    UPDATE expenses SET
      required_approval_steps_snapshot = v_resolved_steps,
      auto_approved                    = true,
      status                           = 'approved',
      submitted_at                     = now(),
      submitted_by                     = v_caller_profile,
      approved_at                      = now(),
      approved_by                      = v_caller_profile,
      idempotency_key                  = COALESCE(p_idempotency_key, idempotency_key)
    WHERE id = p_expense_id;

    -- Emit balanced JE via helper (stamps je_id on expense row)
    v_je_id := _emit_expense_je(p_expense_id);

    -- audit_logs.actor_id référence user_profiles(id), pas auth.users(id).
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_caller_profile, 'expense.auto_approved', 'expense', p_expense_id,
            jsonb_build_object('amount', v_expense.amount, 'je_id', v_je_id, 'role', v_caller_role));

    RETURN jsonb_build_object(
      'expense_id',     p_expense_id,
      'status',         'approved',
      'auto_approved',  true,
      'steps_required', 0
    );
  ELSE
    -- Multi-step path: freeze snapshot, set status=submitted
    UPDATE expenses SET
      required_approval_steps_snapshot = v_resolved_steps,
      auto_approved                    = false,
      status                           = 'submitted',
      submitted_at                     = now(),
      submitted_by                     = v_caller_profile,
      idempotency_key                  = COALESCE(p_idempotency_key, idempotency_key)
    WHERE id = p_expense_id;

    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_caller_profile, 'expense.submitted', 'expense', p_expense_id,
            jsonb_build_object('amount', v_expense.amount, 'steps_required', v_step_count,
                               'approver_required_by_policy', v_forced_step));

    RETURN jsonb_build_object(
      'expense_id',     p_expense_id,
      'status',         'submitted',
      'auto_approved',  false,
      'steps_required', v_step_count
    );
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.set_expense_threshold_v4(p_threshold_id uuid DEFAULT NULL::uuid, p_category_id uuid DEFAULT NULL::uuid, p_amount_min numeric DEFAULT 0, p_amount_max numeric DEFAULT NULL::numeric, p_steps jsonb DEFAULT '[]'::jsonb)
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
BEGIN
  IF v_caller_uid IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: caller not authenticated'
      USING ERRCODE = '28000';
  END IF;

  IF NOT has_permission(v_caller_uid, 'expenses.thresholds.write') THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: missing permission expenses.thresholds.write'
      USING ERRCODE = '42501';
  END IF;

  SELECT id, role_code INTO v_caller_profile, v_caller_role FROM user_profiles
    WHERE auth_user_id = v_caller_uid AND deleted_at IS NULL LIMIT 1;
  IF v_caller_profile IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: no user_profile for caller' USING ERRCODE = '28000';
  END IF;

  IF jsonb_typeof(p_steps) != 'array' THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: p_steps must be a JSONB array'
      USING ERRCODE = '22023';
  END IF;

  -- ADR-055 règle 5 : un palier sans approbateur ne s'écrit que par le SUPER_ADMIN.
  IF jsonb_array_length(p_steps) = 0 AND v_caller_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: threshold_steps_required — only SUPER_ADMIN can save a bracket without approval steps'
      USING ERRCODE = '42501';
  END IF;

  FOR v_step IN SELECT jsonb_array_elements(p_steps) LOOP
    IF jsonb_typeof(v_step -> 'role_codes') != 'array'
       OR jsonb_array_length(v_step -> 'role_codes') = 0
       OR jsonb_typeof(v_step -> 'label') != 'string'
       OR length(v_step ->> 'label') = 0
    THEN
      RAISE EXCEPTION 'set_expense_threshold_v4: invalid step shape — each step needs non-empty role_codes array + non-empty label'
        USING ERRCODE = '22023';
    END IF;

    -- 4b (2026-09-09, audit finding n°5) : le rôle doit EXISTER, et l'étape doit être
    -- satisfiable par au moins un rôle porteur de `expenses.approve`.
    SELECT rc INTO v_unknown
      FROM jsonb_array_elements_text(v_step -> 'role_codes') AS rc
     WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.code = rc)
     LIMIT 1;
    IF v_unknown IS NOT NULL THEN
      RAISE EXCEPTION 'set_expense_threshold_v4: unknown role_code % in step "%"',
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
      RAISE EXCEPTION 'set_expense_threshold_v4: step "%" has no role holding expenses.approve — nobody could ever approve it',
        v_step ->> 'label'
        USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF p_amount_max IS NULL THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: p_amount_max must not be NULL'
      USING ERRCODE = '22023';
  END IF;

  IF p_amount_max <= p_amount_min THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: p_amount_max must be > p_amount_min'
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*) INTO v_overlap
  FROM expense_approval_thresholds
  WHERE id IS DISTINCT FROM p_threshold_id
    AND category_id IS NOT DISTINCT FROM p_category_id
    AND p_amount_min < amount_max
    AND p_amount_max > amount_min;

  IF v_overlap > 0 THEN
    RAISE EXCEPTION 'set_expense_threshold_v4: threshold_overlap — another row covers part of [%, %) for this category',
      p_amount_min, p_amount_max
      USING ERRCODE = 'P0002';
  END IF;

  IF p_threshold_id IS NULL THEN
    INSERT INTO expense_approval_thresholds (category_id, amount_min, amount_max, steps)
    VALUES (p_category_id, p_amount_min, p_amount_max, p_steps)
    RETURNING id INTO v_result_id;
  ELSE
    UPDATE expense_approval_thresholds
    SET category_id = p_category_id,
        amount_min  = p_amount_min,
        amount_max  = p_amount_max,
        steps       = p_steps
    WHERE id = p_threshold_id
    RETURNING id INTO v_result_id;

    IF v_result_id IS NULL THEN
      RAISE EXCEPTION 'set_expense_threshold_v4: threshold % not found', p_threshold_id
        USING ERRCODE = 'P0002';
    END IF;
  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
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
    )
  );

  RETURN v_result_id;
END $function$;

COMMENT ON FUNCTION public.submit_expense_v4(uuid, uuid) IS
  'Soumet une dépense brouillon. ADR-055 règle 4 (2026-12-05) : l''approbation d''office sans étape est réservée au SUPER_ADMIN ; les autres rôles reçoivent une étape d''approbation.';
COMMENT ON FUNCTION public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb) IS
  'Crée ou modifie un palier d''approbation. ADR-055 règle 5 (2026-12-05) : un palier sans étape est réservé au SUPER_ADMIN (threshold_steps_required).';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_expense_v4(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_expense_v4(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_expense_threshold_v4(uuid, uuid, numeric, numeric, jsonb) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.submit_expense_v3(uuid, uuid);
DROP FUNCTION IF EXISTS public.set_expense_threshold_v3(uuid, uuid, numeric, numeric, jsonb);
