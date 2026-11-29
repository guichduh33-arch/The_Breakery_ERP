-- 20261130000002_reclass_boss_withdrawals_to_safe.sql
--
-- Décision de Mamat du 2026-11-30 : les retraits « Boss withdrawal » passés
-- jusqu'ici (crédit 1110, débit 3110) étaient en réalité de l'argent rangé au
-- coffre. Ils passent sur le coffre 11101 (CASH_WALLET_SAFE).
--
-- Une écriture validée ne se réécrit pas. Chaque retrait reçoit une écriture
-- de reclassement à sa propre date : débit 11101, crédit 3110, même montant.
-- Après coup, 3110 est à zéro pour ces retraits et le coffre porte l'argent ;
-- 1110 ne bouge pas. L'écriture d'origine reste lisible, son reclassement la
-- référence (`reference_id`).
--
-- La fonction ne connaît aucun identifiant ni aucun montant : les écritures à
-- reclasser arrivent en argument, au moment de l'appel. Elle les vérifie TOUTES
-- avant d'en écrire une : écriture validée, exactement deux lignes, crédit 1110
-- et débit 3110 du même montant, période ouverte, pas déjà reclassée. Rejeu :
-- l'index d'idempotence du journal (`reference_type`, `reference_id`,
-- `metadata->>'movement_type'`) refuse un second reclassement de la même
-- écriture. La simulation, par défaut, n'écrit rien ; un `p_dry_run` NULL est
-- refusé ; le passage réel exige l'acteur (un `user_profiles.id`).
--
-- Réservée au service_role, comme `post_bank_books_import_v1`.

CREATE FUNCTION public.reclass_boss_withdrawals_to_safe_v1(
  p_entry_ids uuid[],
  p_dry_run   boolean DEFAULT true,
  p_actor     uuid    DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_kind     CONSTANT text := 'boss_withdrawal_safe_reclass';
  v_safe     uuid := resolve_mapping_account('CASH_WALLET_SAFE');
  v_drawing  uuid;
  v_undepo   uuid;
  v_id       uuid;
  v_je       RECORD;
  v_amount   numeric(14,2);
  v_total    numeric(14,2) := 0;
  v_new_id   uuid;
  v_entry_no text;
  v_plan     jsonb := '[]'::jsonb;
  v_posted   jsonb := '[]'::jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('boss-withdrawal-safe-reclass', 0));

  IF p_dry_run IS NULL THEN
    RAISE EXCEPTION 'dry_run_flag_required' USING ERRCODE = 'P0001';
  END IF;
  IF NOT p_dry_run AND (p_actor IS NULL OR NOT EXISTS (
       SELECT 1 FROM user_profiles WHERE id = p_actor AND deleted_at IS NULL)) THEN
    RAISE EXCEPTION 'actor_profile_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_entry_ids IS NULL OR cardinality(p_entry_ids) = 0 THEN
    RAISE EXCEPTION 'entry_ids_required' USING ERRCODE = 'P0001';
  END IF;
  IF cardinality(p_entry_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_entry_ids) x) THEN
    RAISE EXCEPTION 'duplicate_entry_ids' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_drawing FROM accounts WHERE code = '3110' AND deleted_at IS NULL;
  SELECT id INTO v_undepo  FROM accounts WHERE code = '1110' AND deleted_at IS NULL;

  -- 1. Tout vérifier avant d'écrire.
  FOREACH v_id IN ARRAY p_entry_ids LOOP
    SELECT id, entry_number, entry_date, status INTO v_je
      FROM journal_entries WHERE id = v_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'entry_not_found: %', v_id USING ERRCODE = 'P0002';
    END IF;
    IF v_je.status <> 'posted' THEN
      RAISE EXCEPTION 'entry_not_posted: %', v_je.entry_number USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM journal_entry_lines WHERE journal_entry_id = v_id) <> 2 THEN
      RAISE EXCEPTION 'entry_not_two_lines: %', v_je.entry_number USING ERRCODE = 'P0001';
    END IF;
    SELECT l.credit INTO v_amount FROM journal_entry_lines l
     WHERE l.journal_entry_id = v_id AND l.account_id = v_undepo
       AND l.credit > 0 AND l.debit = 0;
    IF v_amount IS NULL OR NOT EXISTS (
         SELECT 1 FROM journal_entry_lines l
          WHERE l.journal_entry_id = v_id AND l.account_id = v_drawing
            AND l.debit = v_amount AND l.credit = 0) THEN
      RAISE EXCEPTION 'entry_not_boss_withdrawal: %', v_je.entry_number USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM journal_entries
                WHERE reference_type = 'manual' AND reference_id = v_id
                  AND metadata->>'movement_type' = c_kind) THEN
      RAISE EXCEPTION 'entry_already_reclassed: %', v_je.entry_number USING ERRCODE = 'P0003';
    END IF;
    PERFORM check_fiscal_period_open(v_je.entry_date);

    v_total := v_total + v_amount;
    v_plan := v_plan || jsonb_build_object('entry_number', v_je.entry_number,
                                           'date', v_je.entry_date, 'amount', v_amount);
  END LOOP;

  IF p_dry_run THEN
    RETURN jsonb_build_object('dry_run', true, 'posted', false,
                              'entries', v_plan, 'total', v_total);
  END IF;

  -- 2. Écrire, dans l'ordre reçu.
  FOREACH v_id IN ARRAY p_entry_ids LOOP
    SELECT id, entry_number, entry_date INTO v_je FROM journal_entries WHERE id = v_id;
    SELECT l.credit INTO v_amount FROM journal_entry_lines l
     WHERE l.journal_entry_id = v_id AND l.account_id = v_undepo AND l.credit > 0;
    v_entry_no := next_journal_entry_number(v_je.entry_date);

    INSERT INTO journal_entries (
      entry_number, entry_date, description, reference_type, reference_id,
      status, total_debit, total_credit, created_by, metadata
    ) VALUES (
      v_entry_no, v_je.entry_date,
      'Reclass to Safe — ' || v_je.entry_number || ' (Boss withdrawal)',
      'manual', v_id, 'posted', v_amount, v_amount, p_actor,
      jsonb_build_object('movement_type', c_kind, 'kind', c_kind,
                         'reclassed_entry', v_je.entry_number)
    ) RETURNING id INTO v_new_id;

    INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
      (v_new_id, v_safe,    v_amount, 0, 'Cash kept in the safe — ' || v_je.entry_number),
      (v_new_id, v_drawing, 0, v_amount, 'Cancels Boss withdrawal ' || v_je.entry_number);

    v_posted := v_posted || jsonb_build_object('entry_number', v_entry_no,
                                               'reclassed_entry', v_je.entry_number,
                                               'date', v_je.entry_date, 'amount', v_amount);
  END LOOP;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES ('accounting.boss_withdrawal_safe_reclass.posted', 'journal_entries', v_new_id,
          jsonb_build_object('kind', c_kind, 'entries', v_posted, 'total', v_total),
          p_actor);

  RETURN jsonb_build_object('dry_run', false, 'posted', true,
                            'entries', v_posted, 'total', v_total);
END;
$function$;

REVOKE ALL ON FUNCTION public.reclass_boss_withdrawals_to_safe_v1(uuid[], boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reclass_boss_withdrawals_to_safe_v1(uuid[], boolean, uuid) TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
