-- ADR-052, décisions 1 à 3 (évolution F9-01 de l'audit Finance du 2026-11-30) :
-- contre-passation d'une écriture de type manuel, en un appel.
--
-- Règles portées par le serveur :
--   - seules les écritures `reference_type = 'manual'` se contre-passent ici ;
--     un flux métier se corrige par son propre geste ;
--   - la contre-passation est datée du jour métier et exige une période ouverte ;
--   - même droit que la création (`accounting.je.create_manual`), PIN de
--     l'auteur, motif obligatoire (3 à 500 caractères) ;
--   - une écriture ne se contre-passe qu'une fois, et une contre-passation ne
--     se contre-passe pas ;
--   - réserve de l'ADR-048 : refus si la contre-passation ajoute une ligne sur
--     un compte dont le rapprochement bancaire est finalisé pour le jour.
--
-- Patron : la contre-passation de caisse (famille
-- `_reverse_shift_journal_entry`). Lignes inversées, totaux échangés, lien
-- dans les métadonnées (`reverses` sur la nouvelle, `reversed_by` sur
-- l'originale), verrou de ligne sur l'originale. Aucune colonne nouvelle.
--
-- Idempotence métier : la clé du client est gardée dans les métadonnées de la
-- contre-passation. Un rejeu par le même profil avec la même clé rend la
-- première réponse ; une autre clé sur une écriture déjà contre-passée est
-- refusée. Le verrou de ligne sur l'originale sérialise deux appels
-- concurrents ; après le verrou, la clé est relue pour qu'un rejeu concurrent
-- rende la première réponse.
--
-- Le rejeu est servi avant la vérification du PIN, comme pour la
-- contre-passation d'un paiement fournisseur (famille `reverse_po_payment`) :
-- il ne rend que les identifiants de la contre-passation déjà posée par ce
-- même profil, sous sa permission.

-- Recherche du lien de contre-passation (contrôles « déjà contre-passée » et
-- rejeu) : index partiel, seules les contre-passations portent la clé.
CREATE INDEX IF NOT EXISTS journal_entries_reverses_idx
  ON public.journal_entries ((metadata->>'reverses'))
  WHERE metadata ? 'reverses';

CREATE OR REPLACE FUNCTION public.reverse_manual_je_v1(
  p_je_id           uuid,
  p_reason          text,
  p_manager_pin     text,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid     uuid := auth.uid();
  v_profile uuid;
  v_reason  text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_orig    journal_entries%ROWTYPE;
  v_prev    journal_entries%ROWTYPE;
  v_today   date := CURRENT_DATE;
  v_new     uuid;
  v_no      text;
  v_desc    text;
BEGIN
  IF p_je_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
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
   WHERE auth_user_id = v_uid AND deleted_at IS NULL
   LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public.has_permission(v_uid, 'accounting.je.create_manual') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  -- Rejeu : la contre-passation déjà posée avec cette clé par ce profil.
  SELECT * INTO v_prev FROM journal_entries
   WHERE metadata->>'reverses' = p_je_id::text
     AND metadata->>'idempotency_key' = p_idempotency_key::text
     AND created_by = v_profile
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true, 'je_id', v_prev.id, 'entry_number', v_prev.entry_number,
      'entry_date', v_prev.entry_date, 'reverses', p_je_id, 'replayed', true);
  END IF;

  -- Un PIN faux se RETOURNE au lieu de lever : le compteur de verrouillage
  -- incrémenté par _verify_pin_with_lockout doit survivre à la réponse.
  IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  SELECT * INTO v_orig FROM journal_entries WHERE id = p_je_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'journal_entry_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- Rejeu concurrent : un appel de même clé a pu commiter pendant l'attente du
  -- verrou. Il rend alors la première réponse, pas un refus.
  SELECT * INTO v_prev FROM journal_entries
   WHERE metadata->>'reverses' = p_je_id::text
     AND metadata->>'idempotency_key' = p_idempotency_key::text
     AND created_by = v_profile
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true, 'je_id', v_prev.id, 'entry_number', v_prev.entry_number,
      'entry_date', v_prev.entry_date, 'reverses', p_je_id, 'replayed', true);
  END IF;
  IF v_orig.reference_type IS DISTINCT FROM 'manual' THEN
    RAISE EXCEPTION 'not_manual_entry' USING ERRCODE = 'P0001';
  END IF;
  IF v_orig.status NOT IN ('posted', 'locked') THEN
    RAISE EXCEPTION 'journal_entry_not_posted' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(v_orig.metadata, '{}'::jsonb) ? 'reverses' THEN
    RAISE EXCEPTION 'reversal_not_reversible' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM journal_entries
              WHERE metadata->>'reverses' = p_je_id::text) THEN
    RAISE EXCEPTION 'journal_entry_already_reversed' USING ERRCODE = 'P0001';
  END IF;

  PERFORM check_fiscal_period_open(v_today);

  -- Réserve de l'ADR-048 : une ligne neuve sur un compte bancaire dans une
  -- période de rapprochement finalisée casserait l'empreinte de ce rapprochement.
  IF EXISTS (SELECT 1 FROM bank_reconciliations r
               JOIN journal_entry_lines l ON l.account_id = r.account_id
              WHERE l.journal_entry_id = p_je_id
                AND r.status = 'finalized'
                AND v_today BETWEEN r.period_start AND r.period_end) THEN
    RAISE EXCEPTION 'bank_period_finalized' USING ERRCODE = 'P0001';
  END IF;

  v_no   := next_journal_entry_number(v_today);
  v_desc := 'Reversal of ' || v_orig.entry_number || ': ' || v_reason;

  INSERT INTO journal_entries (entry_number, entry_date, description, reference_type,
                               reference_id, status, total_debit, total_credit,
                               created_by, metadata)
  VALUES (v_no, v_today, v_desc, 'manual', NULL, 'posted',
          v_orig.total_credit, v_orig.total_debit, v_profile,
          jsonb_build_object('reverses', p_je_id,
                             'reason', v_reason,
                             'idempotency_key', p_idempotency_key))
  RETURNING id INTO v_new;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
  SELECT v_new, l.account_id, l.credit, l.debit,
         'Reversal: ' || COALESCE(NULLIF(btrim(l.description), ''), v_orig.entry_number)
    FROM journal_entry_lines l
   WHERE l.journal_entry_id = p_je_id
   ORDER BY l.id;

  UPDATE journal_entries
     SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('reversed_by', v_new)
   WHERE id = p_je_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
  VALUES (
    v_profile, 'accounting.je.manual_reversed', 'journal_entries', p_je_id,
    jsonb_build_object(
      'reason',                v_reason,
      'original_entry_number', v_orig.entry_number,
      'original_entry_date',   v_orig.entry_date,
      'reversal_je_id',        v_new,
      'reversal_entry_number', v_no,
      'entry_date',            v_today),
    jsonb_build_object(
      'total_debit', v_orig.total_debit, 'total_credit', v_orig.total_credit));

  RETURN jsonb_build_object(
    'ok', true, 'je_id', v_new, 'entry_number', v_no, 'entry_date', v_today,
    'reverses', p_je_id, 'replayed', false);
END;
$function$;

COMMENT ON FUNCTION public.reverse_manual_je_v1(uuid, text, text, uuid) IS
  'ADR-052 : contre-passation d''une écriture manuelle, datée du jour, sous accounting.je.create_manual, PIN et motif ; une seule fois.';

REVOKE ALL ON FUNCTION public.reverse_manual_je_v1(uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_manual_je_v1(uuid, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.reverse_manual_je_v1(uuid, text, text, uuid) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
