-- Lot antifraude 4, second profil (2026-12-05) — ADR-055 règle 6.
--
-- Au-dessus de 1 000 000 IDR, un second profil approuve :
--   · une écriture comptable manuelle (create_manual_je) ;
--   · un dépôt bancaire depuis la caisse ou le coffre (record_cash_wallet_movement,
--     types `bank_deposit` et `safe_bank_deposit`) ;
--   · le passage en perte d'une créance B2B (adjust_b2b_balance, delta négatif).
--
-- Choix de méthode (ADR-055) : le second profil est un PIN vérifié côté serveur,
-- avec verrouillage, d'un profil actif distinct de l'appelant qui porte la même
-- permission que le geste. Il est tracé dans `audit_logs` (`second_approver_id`).
-- Un PIN faux RETOURNE `invalid_approver_pin` (jamais RAISE) : le compteur
-- d'échecs du second profil est ainsi commité, comme pour le PIN de l'appelant.
--
-- Écriture manuelle : `create_manual_je_v2` reste le moteur interne des RPC de
-- rapprochement bancaire et d'import du journal de caisse, qui l'appellent avec
-- leur propre preuve (ligne bancaire, fichier importé). Elle est retirée aux rôles
-- applicatifs, comme `discard_held_order` au lot 3 ; l'écran passe par la
-- nouvelle porte `create_manual_je_v3`, qui contrôle le second profil puis
-- délègue. Les deux autres familles sont bumpées depuis leur corps live.

-- ---------------------------------------------------------------------------
-- Helper : vérification du second profil
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._verify_second_approver_v1(p_caller_profile uuid, p_approver_id uuid, p_approver_pin text, p_permission text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_auth uuid;
BEGIN
  IF p_approver_id IS NULL OR p_approver_pin IS NULL OR length(p_approver_pin) < 4 THEN
    RAISE EXCEPTION 'second_approver_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_approver_id = p_caller_profile THEN
    RAISE EXCEPTION 'second_approver_same_profile' USING ERRCODE = 'P0003';
  END IF;
  SELECT auth_user_id INTO v_auth FROM user_profiles
   WHERE id = p_approver_id AND deleted_at IS NULL AND is_active IS TRUE;
  IF v_auth IS NULL OR NOT public.has_permission(v_auth, p_permission) THEN
    RAISE EXCEPTION 'second_approver_not_allowed' USING ERRCODE = 'P0003';
  END IF;
  RETURN public._verify_pin_with_lockout(p_approver_id, p_approver_pin);
END $function$;

-- ---------------------------------------------------------------------------
-- Liste des seconds profils possibles pour un geste (écran BO)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_second_approvers_v1(p_permission text)
 RETURNS TABLE(id uuid, full_name text, employee_code text, role_code text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_profile uuid;
BEGIN
  IF p_permission IS NULL OR p_permission NOT IN
     ('accounting.je.create_manual', 'accounting.cash.write', 'b2b.balance.adjust') THEN
    RAISE EXCEPTION 'permission_not_supported' USING ERRCODE = '22023';
  END IF;
  IF v_uid IS NULL OR NOT public.has_permission(v_uid, p_permission) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT up.id INTO v_profile FROM user_profiles up
   WHERE up.auth_user_id = v_uid AND up.deleted_at IS NULL LIMIT 1;

  RETURN QUERY
    SELECT up.id, up.full_name::text, up.employee_code::text, up.role_code::text
      FROM user_profiles up
     WHERE up.deleted_at IS NULL AND up.is_active IS TRUE
       AND up.auth_user_id IS NOT NULL
       AND up.id IS DISTINCT FROM v_profile
       AND public.has_permission(up.auth_user_id, p_permission)
     ORDER BY up.full_name;
END $function$;

-- ---------------------------------------------------------------------------
-- Écriture manuelle — create_manual_je_v3 (porte de l'écran)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_manual_je_v3(p_description text, p_entry_date date, p_lines jsonb, p_manager_pin text, p_approver_id uuid DEFAULT NULL::uuid, p_approver_pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_profile  uuid;
  v_total    numeric(14,2) := 0;
  v_line     jsonb;
  v_result   jsonb;
  v_approved boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT id INTO v_profile FROM user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public.has_permission(v_uid, 'accounting.je.create_manual') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  -- ADR-055 règle 6 : au-dessus de 1 000 000 IDR (total des débits), un second profil.
  IF p_lines IS NOT NULL AND jsonb_typeof(p_lines) = 'array' THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
      v_total := v_total + GREATEST(COALESCE((v_line->>'debit')::numeric(14,2), 0), 0);
    END LOOP;
  END IF;
  IF v_total > 1000000 THEN
    -- Le PIN de l'appelant et la période passent AVANT le second profil : une
    -- écriture refusée de toute façon ne consomme pas le PIN d'un tiers, et un
    -- appelant sans son propre PIN ne peut pas sonder celui du second profil.
    -- create_manual_je_v2 revérifie ensuite tout (PIN, forme, équilibre, période).
    IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
      RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
    END IF;
    IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
    END IF;
    PERFORM check_fiscal_period_open(p_entry_date);
    IF NOT public._verify_second_approver_v1(v_profile, p_approver_id, p_approver_pin,
                                             'accounting.je.create_manual') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_approver_pin');
    END IF;
    v_approved := true;
  END IF;

  v_result := public.create_manual_je_v2(p_description, p_entry_date, p_lines, p_manager_pin);

  IF v_approved AND v_result ? 'je_id' THEN
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_profile, 'accounting.je.second_approved', 'journal_entries', (v_result->>'je_id')::uuid,
            jsonb_build_object('second_approver_id', p_approver_id, 'total_debit', v_total,
                               'threshold', 1000000));
  END IF;

  RETURN v_result;
END $function$;

-- ---------------------------------------------------------------------------
-- Dépôt bancaire — record_cash_wallet_movement_v4 (retour jsonb)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_cash_wallet_movement_v4(p_movement_type text, p_amount numeric, p_movement_date date, p_remark text, p_idempotency_key uuid, p_wallet_code text DEFAULT NULL::text, p_approver_id uuid DEFAULT NULL::uuid, p_approver_pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor_profile UUID := _current_profile_id();  -- audit_logs.actor_id = user_profiles.id, jamais auth.uid()
  v_uid        UUID := auth.uid();
  v_existing   UUID;
  v_dr_key     TEXT;
  v_cr_key     TEXT;
  v_dr_acc     UUID;
  v_cr_acc     UUID;
  v_wallet_key TEXT;
  v_entry_no   TEXT;
  v_je_id      UUID;
  v_label      TEXT;
  v_approved   BOOLEAN := false;
BEGIN
  -- Base permission gate (defense in depth on top of UI gate)
  IF NOT public.has_permission(v_uid, 'accounting.cash.write') THEN
    RAISE EXCEPTION 'permission_denied: accounting.cash.write required' USING ERRCODE = 'P0001';
  END IF;

  -- Stricter gate for adjustments + Boss withdrawal (spec §3/§6).
  IF p_movement_type IN ('adjustment_gain', 'adjustment_loss', 'boss_withdrawal') THEN
    IF NOT public.has_permission(v_uid, 'accounting.cash.adjust') THEN
      RAISE EXCEPTION 'permission_denied: accounting.cash.adjust required for %', p_movement_type
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'P0001';
  END IF;

  SELECT je_id INTO v_existing FROM cash_movement_idempotency_keys
    WHERE idempotency_key = p_idempotency_key;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object('je_id', v_existing, 'idempotent_replay', true);
  END IF;

  IF p_movement_type IN ('adjustment_gain', 'adjustment_loss') THEN
    v_wallet_key := CASE p_wallet_code
      WHEN '1110'  THEN 'CASH_WALLET_UNDEPOSITED'
      WHEN '11101' THEN 'CASH_WALLET_SAFE'
      WHEN '1111'  THEN 'CASH_WALLET_PETTY'
      WHEN '1117'  THEN 'CASH_WALLET_SMALL_MONEY'
      ELSE NULL END;
    IF v_wallet_key IS NULL THEN
      RAISE EXCEPTION 'adjustment requires p_wallet_code in (1110,11101,1111,1117)' USING ERRCODE = 'P0001';
    END IF;
    IF p_remark IS NULL OR length(trim(p_remark)) = 0 THEN
      RAISE EXCEPTION 'adjustment requires a remark (reason)' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT dr, cr, lbl INTO v_dr_key, v_cr_key, v_label FROM (VALUES
    ('undepo_to_petty',  'CASH_WALLET_PETTY',          'CASH_WALLET_UNDEPOSITED',     'Transfer Undeposited → Petty Cash'),
    ('petty_to_undepo',  'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_PETTY',           'Transfer Petty Cash → Undeposited'),
    ('bank_deposit',     'CASH_BANK_OPERATING',        'CASH_WALLET_UNDEPOSITED',     'Bank deposit'),
    ('boss_withdrawal',  'OWNER_DRAWING',              'CASH_WALLET_UNDEPOSITED',     'Boss withdrawal'),
    ('small_money_lend', 'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_SMALL_MONEY',     'Small Money lends to Undeposited'),
    ('small_money_repay','CASH_WALLET_SMALL_MONEY',    'CASH_WALLET_UNDEPOSITED',     'Repay Small Money'),
    ('undepo_to_safe',   'CASH_WALLET_SAFE',           'CASH_WALLET_UNDEPOSITED',     'Transfer Undeposited → Safe'),
    ('safe_to_undepo',   'CASH_WALLET_UNDEPOSITED',    'CASH_WALLET_SAFE',            'Transfer Safe → Undeposited'),
    ('safe_to_petty',    'CASH_WALLET_PETTY',          'CASH_WALLET_SAFE',            'Transfer Safe → Petty Cash'),
    ('safe_bank_deposit','CASH_BANK_OPERATING',        'CASH_WALLET_SAFE',            'Bank deposit from Safe'),
    ('adjustment_gain',  v_wallet_key,                 'SHIFT_CASH_VARIANCE_INCOME',  'Cash count overage'),
    ('adjustment_loss',  'SHIFT_CASH_VARIANCE_EXPENSE', v_wallet_key,                 'Cash count shortage')
  ) AS m(mt, dr, cr, lbl) WHERE m.mt = p_movement_type;

  IF v_dr_key IS NULL OR v_cr_key IS NULL THEN
    RAISE EXCEPTION 'unknown movement_type: %', p_movement_type USING ERRCODE = 'P0001';
  END IF;

  PERFORM check_fiscal_period_open(p_movement_date);

  -- ADR-055 règle 6 : un dépôt bancaire au-dessus de 1 000 000 IDR exige un second
  -- profil. Contrôlé après la période : un mouvement refusé ne consomme pas son PIN.
  IF p_movement_type IN ('bank_deposit', 'safe_bank_deposit') AND p_amount > 1000000 THEN
    IF NOT public._verify_second_approver_v1(v_actor_profile, p_approver_id, p_approver_pin,
                                             'accounting.cash.write') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_approver_pin');
    END IF;
    v_approved := true;
  END IF;

  v_dr_acc := resolve_mapping_account(v_dr_key);
  v_cr_acc := resolve_mapping_account(v_cr_key);
  v_entry_no := next_journal_entry_number(p_movement_date);

  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by
  ) VALUES (
    v_entry_no, p_movement_date,
    v_label || COALESCE(' — ' || left(p_remark, 80), ''),
    'cash_movement', p_idempotency_key,
    'posted', p_amount, p_amount, v_actor_profile
  ) RETURNING id INTO v_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_dr_acc, p_amount, 0, COALESCE(p_remark, v_label)),
    (v_je_id, v_cr_acc, 0, p_amount, COALESCE(p_remark, v_label));

  INSERT INTO cash_movement_idempotency_keys (idempotency_key, je_id)
    VALUES (p_idempotency_key, v_je_id);

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor_profile, 'cash.wallet_movement', 'journal_entries', v_je_id,
          jsonb_build_object('movement_type', p_movement_type, 'amount', p_amount,
                             'date', p_movement_date, 'remark', p_remark,
                             'second_approver_id', CASE WHEN v_approved THEN p_approver_id END));

  RETURN jsonb_build_object('je_id', v_je_id, 'idempotent_replay', false);
EXCEPTION WHEN unique_violation THEN
  SELECT je_id INTO v_existing FROM cash_movement_idempotency_keys
    WHERE idempotency_key = p_idempotency_key;
  RETURN jsonb_build_object('je_id', v_existing, 'idempotent_replay', true);
END $function$;

-- ---------------------------------------------------------------------------
-- Passage en perte B2B — adjust_b2b_balance_v4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.adjust_b2b_balance_v4(p_customer_id uuid, p_delta numeric, p_reason text, p_manager_pin text, p_idempotency_key uuid DEFAULT NULL::uuid, p_approver_id uuid DEFAULT NULL::uuid, p_approver_pin text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid             UUID := auth.uid();
  v_profile_id      UUID;
  v_customer_type   customer_type;
  v_balance_before  NUMERIC(14,2);
  v_balance_after   NUMERIC(14,2);
  v_existing_log_id BIGINT;
  v_existing_meta   JSONB;
  v_audit_id        BIGINT;
  v_amt             NUMERIC(14,2);
  v_ar_id           UUID;
  v_adj_id          UUID;
  v_je_id           UUID;
  v_entry_no        TEXT;
  v_now             TIMESTAMPTZ := now();
  v_approved        BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_profile_id
    FROM user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL
   LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF NOT has_permission(v_uid, 'b2b.balance.adjust') THEN
    RAISE EXCEPTION 'permission_denied: b2b.balance.adjust' USING ERRCODE = 'P0003';
  END IF;

  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public._verify_pin_with_lockout(v_profile_id, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  IF p_delta IS NULL OR p_delta = 0 THEN
    RAISE EXCEPTION 'invalid_delta' USING ERRCODE = 'P0001';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = 'P0001';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id, metadata INTO v_existing_log_id, v_existing_meta
      FROM audit_logs
     WHERE action = 'b2b.balance.adjusted'
       AND metadata ? 'idempotency_key'
       AND metadata->>'idempotency_key' = p_idempotency_key::text
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'customer_id',       (v_existing_meta->>'customer_id')::uuid,
        'balance_before',    (v_existing_meta->>'balance_before')::numeric,
        'balance_after',     (v_existing_meta->>'balance_after')::numeric,
        'delta',             (v_existing_meta->>'delta')::numeric,
        'je_id',             NULLIF(v_existing_meta->>'je_id','')::uuid,
        'audit_log_id',      v_existing_log_id,
        'idempotent_replay', TRUE
      );
    END IF;
  END IF;

  -- ADR-055 règle 6 : un passage en perte au-dessus de 1 000 000 IDR exige un second profil.
  IF p_delta < -1000000 THEN
    IF NOT public._verify_second_approver_v1(v_profile_id, p_approver_id, p_approver_pin,
                                             'b2b.balance.adjust') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_approver_pin');
    END IF;
    v_approved := true;
  END IF;

  SELECT customer_type, b2b_current_balance
    INTO v_customer_type, v_balance_before
    FROM customers
   WHERE id = p_customer_id AND deleted_at IS NULL
   FOR UPDATE;

  IF v_customer_type IS NULL THEN
    RAISE EXCEPTION 'customer_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_customer_type <> 'b2b' THEN
    RAISE EXCEPTION 'customer_not_b2b' USING ERRCODE = 'P0001';
  END IF;

  v_balance_before := COALESCE(v_balance_before, 0);
  v_balance_after  := v_balance_before + p_delta;

  IF v_balance_after < 0 THEN
    RAISE EXCEPTION 'balance_underflow (before: %, delta: %, after: %)',
      v_balance_before, p_delta, v_balance_after
      USING ERRCODE = 'P0011';
  END IF;

  v_amt    := abs(p_delta);
  v_ar_id  := resolve_mapping_account('B2B_AR');
  v_adj_id := resolve_mapping_account('B2B_AR_ADJUSTMENT');

  PERFORM check_fiscal_period_open(v_now::date);
  v_entry_no := next_journal_entry_number(v_now::date);

  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by
  ) VALUES (
    v_entry_no, v_now::date,
    'B2B AR adjustment (cust ' || p_customer_id::text || ') — ' || left(p_reason, 160),
    'b2b_adjustment', NULL,
    'posted', v_amt, v_amt, v_profile_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_ar_id,  GREATEST(p_delta, 0::numeric),  GREATEST(-p_delta, 0::numeric), 'AR B2B adjustment'),
    (v_je_id, v_adj_id, GREATEST(-p_delta, 0::numeric), GREATEST(p_delta, 0::numeric),  'AR B2B write-off / recovery');

  UPDATE customers
     SET b2b_current_balance = v_balance_after,
         updated_at = now()
   WHERE id = p_customer_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_profile_id, 'b2b.balance.adjusted', 'customers', p_customer_id,
    jsonb_build_object(
      'customer_id',     p_customer_id,
      'delta',           p_delta,
      'reason',          p_reason,
      'balance_before',  v_balance_before,
      'balance_after',   v_balance_after,
      'idempotency_key', p_idempotency_key,
      'je_id',           v_je_id,
      'second_approver_id', CASE WHEN v_approved THEN p_approver_id END,
      'rpc_version',     'v4'
    )
  ) RETURNING id INTO v_audit_id;

  RETURN jsonb_build_object(
    'customer_id',       p_customer_id,
    'balance_before',    v_balance_before,
    'balance_after',     v_balance_after,
    'delta',             p_delta,
    'je_id',             v_je_id,
    'audit_log_id',      v_audit_id,
    'idempotent_replay', FALSE
  );
END $function$;

-- ---------------------------------------------------------------------------
-- Commentaires, droits, retraits
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public._verify_second_approver_v1(uuid, uuid, text, text) IS
  'Interne. ADR-055 règle 6 : vérifie le second profil (distinct, actif, même permission, PIN avec verrouillage).';
COMMENT ON FUNCTION public.list_second_approvers_v1(text) IS
  'Profils actifs, autres que l''appelant, qui portent la permission du geste (ADR-055 règle 6).';
COMMENT ON FUNCTION public.create_manual_je_v3(text, date, jsonb, text, uuid, text) IS
  'Écriture manuelle de l''écran. ADR-055 règle 6 : au-dessus de 1 000 000 IDR, second profil ; délègue à create_manual_je_v2 (interne).';
COMMENT ON FUNCTION public.create_manual_je_v2(text, date, jsonb, text) IS
  'Interne depuis le 2026-12-05 (ADR-055 règle 6) : moteur des RPC de rapprochement bancaire et d''import du journal de caisse. L''écran passe par create_manual_je_v3.';
COMMENT ON FUNCTION public.record_cash_wallet_movement_v4(text, numeric, date, text, uuid, text, uuid, text) IS
  'Mouvement entre coffres. ADR-055 règle 6 : dépôt bancaire au-dessus de 1 000 000 IDR, second profil.';
COMMENT ON FUNCTION public.adjust_b2b_balance_v4(uuid, numeric, text, text, uuid, uuid, text) IS
  'Ajustement de créance B2B. ADR-055 règle 6 : passage en perte au-dessus de 1 000 000 IDR, second profil.';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON FUNCTION public._verify_second_approver_v1(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_manual_je_v2(text, date, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_second_approvers_v1(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_manual_je_v3(text, date, jsonb, text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_cash_wallet_movement_v4(text, numeric, date, text, uuid, text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.adjust_b2b_balance_v4(uuid, numeric, text, text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._verify_second_approver_v1(uuid, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.create_manual_je_v2(text, date, jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_second_approvers_v1(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_manual_je_v3(text, date, jsonb, text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_cash_wallet_movement_v4(text, numeric, date, text, uuid, text, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.adjust_b2b_balance_v4(uuid, numeric, text, text, uuid, uuid, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.record_cash_wallet_movement_v3(text, numeric, date, text, uuid, text);
DROP FUNCTION IF EXISTS public.adjust_b2b_balance_v3(uuid, numeric, text, text, uuid);
