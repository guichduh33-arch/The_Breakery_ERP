-- Lot A de l'audit du parcours B2B (2026-12-16) : paiements prouvés et réversibles.
--
-- 1. record_b2b_payment v7 -> v8 :
--    - référence obligatoire (texte non vide) pour tout moyen autre que
--      'cash' et 'store_credit' (`reference_required`) ;
--    - jour métier du paiement jamais après aujourd'hui (`paid_at_in_future`) ;
--      au-delà de 30 jours en arrière, confirmation explicite exigée
--      (`p_confirm_backdate`, sinon `paid_at_backdate_confirmation_required`) ;
--    - justificatif optionnel `p_proof_path` dans le bucket privé
--      `b2b-payment-proofs`, stocké dans `b2b_payments.proof_path` ;
--    - une clé d'idempotence rejouée avec un autre client, montant ou moyen est
--      refusée (`idempotency_key_reused`) au lieu de rendre l'ancien résultat ;
--      un rejeu signale aussi un paiement annulé depuis (`voided`).
--    - l'existence de l'objet justificatif est vérifiée EN DERNIER, après toutes
--      les règles (période, trop-perçu, avoir, imputation) : le premier appel,
--      sans fichier déposé, sert de validation serveur complète et le
--      back-office ne dépose le fichier que sur `proof_not_found`.
-- 2. Bucket privé `b2b-payment-proofs` (JPEG, PNG ou PDF) : dépôt avec
--    b2b.payment.record, lecture avec b2b.read, ni écrasement ni suppression.
-- 3. void_b2b_payment_v1 : annulation d'un paiement par contre-passation, sous
--    la nouvelle permission b2b.payment.void (SUPER_ADMIN seul), PIN vérifié avec
--    verrouillage, motif d'au moins 10 caractères dont une lettre. Refus pour
--    un règlement en espèces dont l'argent a pu quitter le compte qui l'a reçu
--    (`cash_already_deposited`). Les allocations du paiement
--    sont SUPPRIMÉES (instantané conservé dans l'audit et dans
--    b2b_payments.allocation) : tous les lecteurs qui somment les allocations
--    (view_b2b_invoices, reconcile_b2b_balance, get_ar_aging, relevés, caisse)
--    ignorent ainsi le paiement annulé sans changement. L'invariant d'allocation
--    devient : paiement actif = Σ allocations = montant ; paiement annulé = 0.
--    Refus si une ligne de l'écriture du paiement est rapprochée d'un relevé.
-- 4. get_b2b_payment_reconciliation_v1 : statut de rapprochement par paiement.
-- 5. _bank_gl_effective (helper interne non versionné, corps repris du live) :
--    l'écriture d'un paiement annulé et sa contre-passation `b2b_payment_void`
--    sortent ensemble du rapprochement bancaire, comme la paire vente/annulation.
--
-- Purge à prévoir : un justificatif déposé dont l'enregistrement échoue ensuite
-- (course entre la validation et le rejeu) reste dans le bucket sans paiement
-- qui le référence. Rien ne se supprime par l'API ; une purge des objets non
-- référencés par b2b_payments.proof_path reste à outiller côté service.

-- 1. Colonnes ------------------------------------------------------------------
ALTER TABLE public.b2b_payments
  ADD COLUMN proof_path text,
  ADD COLUMN voided_at timestamptz,
  ADD COLUMN voided_by uuid REFERENCES public.user_profiles(id),
  ADD COLUMN void_reason text,
  ADD COLUMN void_journal_entry_id uuid REFERENCES public.journal_entries(id);

ALTER TABLE public.b2b_payments
  ADD CONSTRAINT b2b_payments_void_consistency CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL AND void_journal_entry_id IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_journal_entry_id IS NOT NULL
        AND length(btrim(void_reason)) >= 10 AND void_reason ~ '[[:alpha:]]')),
  ADD CONSTRAINT b2b_payments_proof_path_format CHECK (
    proof_path IS NULL OR proof_path ~ '^payments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|pdf)$');

-- Un justificatif ne prouve qu'un seul paiement.
CREATE UNIQUE INDEX b2b_payments_proof_path_key ON public.b2b_payments (proof_path)
  WHERE proof_path IS NOT NULL;

COMMENT ON COLUMN public.b2b_payments.proof_path IS
  'Chemin du justificatif dans le bucket privé b2b-payment-proofs (payments/<client>/<uuid>.<ext>).';
COMMENT ON COLUMN public.b2b_payments.voided_at IS
  'Annulation par void_b2b_payment : allocations retirées, écriture contre-passée (void_journal_entry_id).';

-- Contre-passation d'un paiement B2B : type de référence dédié.
ALTER TABLE public.journal_entries DROP CONSTRAINT journal_entries_reference_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_reference_type_check CHECK (
  reference_type IS NULL OR reference_type = ANY (ARRAY[
    'sale', 'sale_void', 'sale_refund', 'purchase', 'purchase_return', 'purchase_payment',
    'expense', 'expense_payment', 'shift_close', 'adjustment', 'waste', 'opname', 'production',
    'transfer', 'manual', 'pos_outstanding', 'pos_outstanding_payment', 'stock_movement', 'void',
    'refund', 'cash_movement', 'b2b_order', 'b2b_payment', 'b2b_adjustment', 'b2b_order_cancel',
    'year_close', 'store_credit_grant', 'store_credit_conversion', 'store_credit_expiry',
    'customer_advance_receipt', 'customer_advance_application', 'fixed_asset_depreciation',
    'fixed_asset_disposal', 'payroll_deduction', 'b2b_payment_void']::text[]));

-- 2. Invariant d'allocation ----------------------------------------------------
-- Paiement actif : Σ allocations = montant. Paiement annulé : aucune allocation.
CREATE OR REPLACE FUNCTION public.fn_check_b2b_payment_allocated()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids        UUID[];
  v_payment_id UUID;
  v_amount     NUMERIC(14,2);
  v_voided_at  TIMESTAMPTZ;
  v_expected   NUMERIC(14,2);
  v_allocated  NUMERIC(14,2);
BEGIN
  -- Paiements à revérifier : celui que la ligne désigne après l'opération, et,
  -- quand une allocation change de paiement, celui qu'elle vient de quitter.
  -- Une allocation d'ajustement (payment_id NULL) n'a pas de paiement à relire.
  IF TG_TABLE_NAME = 'b2b_payments' THEN
    v_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'DELETE' THEN
    v_ids := ARRAY[OLD.payment_id];
  ELSIF TG_OP = 'UPDATE' AND OLD.payment_id IS DISTINCT FROM NEW.payment_id THEN
    v_ids := ARRAY[NEW.payment_id, OLD.payment_id];
  ELSE
    v_ids := ARRAY[NEW.payment_id];
  END IF;

  FOREACH v_payment_id IN ARRAY v_ids LOOP
    CONTINUE WHEN v_payment_id IS NULL;
    SELECT amount, voided_at INTO v_amount, v_voided_at FROM b2b_payments WHERE id = v_payment_id;
    IF NOT FOUND THEN
      -- Paiement supprimé dans la même transaction : la FK ON DELETE RESTRICT
      -- a déjà exigé la suppression de ses allocations.
      CONTINUE;
    END IF;
    v_expected := CASE WHEN v_voided_at IS NULL THEN v_amount ELSE 0 END;

    SELECT COALESCE(SUM(amount_applied), 0) INTO v_allocated
      FROM b2b_payment_allocations WHERE payment_id = v_payment_id;

    IF v_allocated <> v_expected THEN
      RAISE EXCEPTION 'b2b_payment_allocation_invariant: payment % amount % allocated %',
        v_payment_id, v_expected, v_allocated
        USING ERRCODE = 'P0011',
              DETAIL  = jsonb_build_object(
                'payment_id', v_payment_id,
                'amount',     v_amount,
                'voided',     v_voided_at IS NOT NULL,
                'allocated',  v_allocated
              )::text;
    END IF;
  END LOOP;

  RETURN NULL;
END $function$;

DROP TRIGGER trg_b2b_payments_allocation_invariant ON public.b2b_payments;
CREATE CONSTRAINT TRIGGER trg_b2b_payments_allocation_invariant
  AFTER INSERT OR UPDATE OF amount, voided_at ON public.b2b_payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_check_b2b_payment_allocated();

-- Une annulation est définitive et un justificatif posé ne se remplace pas.
CREATE FUNCTION public._guard_b2b_payment_immutable_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF OLD.voided_at IS NOT NULL AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD) THEN
    RAISE EXCEPTION 'voided_payment_immutable' USING ERRCODE = 'P0003';
  END IF;
  IF OLD.proof_path IS NOT NULL AND NEW.proof_path IS DISTINCT FROM OLD.proof_path THEN
    RAISE EXCEPTION 'payment_proof_immutable' USING ERRCODE = 'P0003';
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public._guard_b2b_payment_immutable_v1() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_b2b_payment_immutable
  BEFORE UPDATE ON public.b2b_payments
  FOR EACH ROW EXECUTE FUNCTION public._guard_b2b_payment_immutable_v1();

-- 3. Bucket privé des justificatifs -------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('b2b-payment-proofs', 'b2b-payment-proofs', false, 5 * 1024 * 1024,
        ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- Chemin imposé : payments/<client>/<uuid>.<jpg|jpeg|png|pdf>.
CREATE POLICY b2b_payment_proofs_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'b2b-payment-proofs'
    AND name ~ '^payments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|pdf)$'
    AND public.has_permission((SELECT auth.uid()), 'b2b.payment.record'));

CREATE POLICY b2b_payment_proofs_select ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'b2b-payment-proofs'
         AND public.has_permission((SELECT auth.uid()), 'b2b.read'));

-- Un justificatif déposé ne s'écrase ni ne se supprime par l'API.
CREATE POLICY b2b_payment_proofs_no_overwrite ON storage.objects AS RESTRICTIVE
  FOR UPDATE TO anon, authenticated
  USING (bucket_id <> 'b2b-payment-proofs')
  WITH CHECK (bucket_id <> 'b2b-payment-proofs');

CREATE POLICY b2b_payment_proofs_no_delete ON storage.objects AS RESTRICTIVE
  FOR DELETE TO anon, authenticated
  USING (bucket_id <> 'b2b-payment-proofs');

-- 4. Permission d'annulation ---------------------------------------------------
INSERT INTO public.permissions (code, module, action, description)
VALUES ('b2b.payment.void', 'b2b', 'payment_void',
        'Void a recorded B2B payment: reverses its journal entry, reopens its invoices and restores the customer balance (PIN required)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_code, permission_code, is_granted)
SELECT 'SUPER_ADMIN', 'b2b.payment.void', true
 WHERE EXISTS (SELECT 1 FROM public.roles WHERE code = 'SUPER_ADMIN')
ON CONFLICT DO NOTHING;

-- 5. record_b2b_payment_v8 -----------------------------------------------------
CREATE FUNCTION public.record_b2b_payment_v8(
  p_customer_id uuid,
  p_amount numeric,
  p_method payment_method,
  p_reference text DEFAULT NULL::text,
  p_paid_at timestamp with time zone DEFAULT now(),
  p_notes text DEFAULT NULL::text,
  p_idempotency_key uuid DEFAULT NULL::uuid,
  p_invoice_ids uuid[] DEFAULT NULL::uuid[],
  p_proof_path text DEFAULT NULL::text,
  p_confirm_backdate boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid              UUID := auth.uid();
  v_profile_id       UUID;
  v_customer_type    customer_type;
  v_balance_before   NUMERIC(14,2);
  v_balance_after    NUMERIC(14,2);
  v_existing_row     b2b_payments%ROWTYPE;
  v_existing_alloc   NUMERIC(14,2);
  v_result           JSONB;
  v_sc_before        NUMERIC(14,2);
  v_sc_after         NUMERIC(14,2);
  v_sc_ledger_id     UUID;
  v_payment_id       UUID;
  v_payment_number   TEXT;
  v_payment_seq      TEXT;
  v_je_id            UUID;
  v_entry_no         TEXT;
  v_cash_or_bank_id  UUID;
  v_ar_id            UUID;
  v_remaining        NUMERIC(14,2);
  v_apply            NUMERIC(14,2);
  v_alloc_json       JSONB := '[]'::jsonb;
  v_target_id        UUID;
  v_fully            BOOLEAN;
  v_inv              RECORD;
  v_reference        TEXT := NULLIF(btrim(COALESCE(p_reference, '')), '');
  v_proof_path       TEXT := NULLIF(btrim(COALESCE(p_proof_path, '')), '');
  v_today            DATE := CURRENT_DATE;
  v_paid_day         DATE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_profile_id
    FROM user_profiles WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE = 'P0001';
  END IF;

  IF NOT has_permission(v_uid, 'b2b.payment.record') THEN
    RAISE EXCEPTION 'permission_denied: b2b.payment.record' USING ERRCODE = 'P0003';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    -- Sérialiser avant toute lecture : un retry concurrent attend le premier résultat.
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'b2b-payment:' || p_idempotency_key::text, 0));
    SELECT * INTO v_existing_row
      FROM b2b_payments WHERE idempotency_key = p_idempotency_key LIMIT 1;
    IF FOUND THEN
      -- Une clé ne rejoue que la même demande : autre client, montant ou moyen = refus.
      IF v_existing_row.customer_id IS DISTINCT FROM p_customer_id
         OR v_existing_row.amount IS DISTINCT FROM p_amount
         OR v_existing_row.method IS DISTINCT FROM p_method THEN
        RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
      END IF;
      SELECT metadata->'result' INTO v_result FROM audit_logs
       WHERE action = 'b2b.payment.recorded' AND entity_id = v_existing_row.id
       LIMIT 1;
      -- Le résultat figé ne sait pas qu'une annulation a pu suivre : `voided` le dit.
      IF v_result IS NOT NULL THEN
        RETURN v_result || jsonb_build_object('idempotent_replay', TRUE,
                                              'voided', v_existing_row.voided_at IS NOT NULL);
      END IF;
      -- Compatibilité : les paiements historiques n'ont pas d'enveloppe conservée.
      SELECT b2b_current_balance INTO v_balance_after
        FROM customers WHERE id = v_existing_row.customer_id;
      SELECT COALESCE(SUM(a.amount_applied), 0) INTO v_existing_alloc
        FROM b2b_payment_allocations a WHERE a.payment_id = v_existing_row.id;
      RETURN jsonb_build_object(
        'payment_id',             v_existing_row.id,
        'payment_number',         v_existing_row.payment_number,
        'allocations', COALESCE((
          SELECT jsonb_agg(jsonb_build_object('invoice_id', a.invoice_id, 'amount_applied', a.amount_applied))
            FROM b2b_payment_allocations a WHERE a.payment_id = v_existing_row.id), '[]'::jsonb),
        'allocation',             v_existing_row.allocation,
        'allocated_total',        v_existing_alloc,
        'unallocated',            v_existing_row.amount - v_existing_alloc,
        'je_id',                  v_existing_row.journal_entry_id,
        'customer_balance_after', COALESCE(v_balance_after, 0),
        'idempotent_replay',      TRUE,
        'voided',                 v_existing_row.voided_at IS NOT NULL
      );
    END IF;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'P0001';
  END IF;

  -- Un règlement non espèces se prouve par sa référence (virement, QRIS, carte).
  IF p_method IS NULL THEN
    RAISE EXCEPTION 'invalid_method' USING ERRCODE = 'P0001';
  END IF;
  IF p_method NOT IN ('cash', 'store_credit') AND v_reference IS NULL THEN
    RAISE EXCEPTION 'reference_required' USING ERRCODE = 'P0001';
  END IF;

  -- Jour métier : le cast ::date suit le fuseau de session (Asia/Makassar).
  IF p_paid_at IS NULL THEN
    RAISE EXCEPTION 'paid_at_required' USING ERRCODE = 'P0001';
  END IF;
  v_paid_day := p_paid_at::date;
  IF v_paid_day > v_today THEN
    RAISE EXCEPTION 'paid_at_in_future' USING ERRCODE = 'P0001';
  END IF;
  IF v_paid_day < v_today - 30 AND p_confirm_backdate IS NOT TRUE THEN
    RAISE EXCEPTION 'paid_at_backdate_confirmation_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT customer_type INTO v_customer_type
    FROM customers WHERE id = p_customer_id AND deleted_at IS NULL LIMIT 1;
  IF v_customer_type IS NULL THEN
    RAISE EXCEPTION 'customer_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_customer_type <> 'b2b' THEN
    RAISE EXCEPTION 'customer_not_b2b' USING ERRCODE = 'P0001';
  END IF;

  -- Justificatif : chemin du client, jamais réutilisé. Son dépôt effectif n'est
  -- vérifié qu'à la fin, une fois toutes les autres règles passées.
  IF v_proof_path IS NOT NULL THEN
    IF v_proof_path !~ '^payments/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|pdf)$'
       OR split_part(v_proof_path, '/', 2) <> p_customer_id::text THEN
      RAISE EXCEPTION 'proof_path_invalid' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM b2b_payments WHERE proof_path = v_proof_path) THEN
      RAISE EXCEPTION 'proof_already_used' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM check_fiscal_period_open(v_paid_day);

  SELECT b2b_current_balance, store_credit_balance INTO v_balance_before, v_sc_before
    FROM customers WHERE id = p_customer_id FOR UPDATE;
  v_balance_before := COALESCE(v_balance_before, 0);
  IF v_balance_before - p_amount < 0 THEN
    RAISE EXCEPTION 'overpayment_not_allowed (balance: %, amount: %)',
      v_balance_before, p_amount USING ERRCODE = 'P0011';
  END IF;
  v_balance_after := v_balance_before - p_amount;

  IF p_method = 'store_credit' AND COALESCE(v_sc_before, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient store credit balance (available: %, requested: %)',
      COALESCE(v_sc_before, 0), p_amount USING ERRCODE = 'P0016';
  END IF;

  -- Même table moyen-vers-compte que la vente (ADR-013 D3). Les espèces
  -- restent sur le coffre non déposé : un règlement B2B n'entre pas dans un tiroir.
  v_cash_or_bank_id := CASE
    WHEN p_method = 'cash' THEN resolve_mapping_account('CASH_WALLET_UNDEPOSITED')
    ELSE resolve_mapping_account(_sale_payment_mapping_key_v1(p_method::text))
  END;
  v_ar_id    := resolve_mapping_account('B2B_AR');
  v_entry_no := next_journal_entry_number(v_paid_day);

  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by
  ) VALUES (
    v_entry_no, v_paid_day,
    'B2B payment received from customer ' || p_customer_id::text,
    'b2b_payment', NULL, 'posted', p_amount, p_amount, v_profile_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_cash_or_bank_id, p_amount, 0, 'B2B payment received (' || p_method::text || ')'),
    (v_je_id, v_ar_id,           0, p_amount, 'B2B AR settlement');

  -- Largeur du numéro : quatre chiffres au minimum, jamais de troncature.
  v_payment_seq    := nextval('b2b_payment_seq')::text;
  v_payment_number := 'BP-' || to_char(p_paid_at, 'YYYY') || '-' ||
                      LPAD(v_payment_seq, GREATEST(4, length(v_payment_seq)), '0');

  INSERT INTO b2b_payments (
    payment_number, customer_id, amount, method, reference, paid_at,
    created_by, idempotency_key, allocation, journal_entry_id, notes, proof_path
  ) VALUES (
    v_payment_number, p_customer_id, p_amount, p_method, v_reference, p_paid_at,
    v_profile_id, p_idempotency_key, '[]'::jsonb, v_je_id, p_notes, v_proof_path
  ) RETURNING id INTO v_payment_id;

  UPDATE journal_entries SET reference_id = v_payment_id WHERE id = v_je_id;

  IF p_method = 'store_credit' THEN
    -- Le verrou client est déjà acquis. La primitive écrit solde + ledger,
    -- sans émettre de JE : celle du règlement porte Dr2220 / Cr1132.
    SELECT a.ledger_id, a.balance_after INTO v_sc_ledger_id, v_sc_after
      FROM _apply_store_credit_v1(
        p_customer_id, -p_amount, 'spend', 'b2b_payments', v_payment_id,
        NULL, v_profile_id, p_idempotency_key) a;
  END IF;

  UPDATE customers SET b2b_current_balance = v_balance_after, updated_at = now()
   WHERE id = p_customer_id;

  v_remaining := p_amount;

  IF p_invoice_ids IS NOT NULL THEN
    FOREACH v_target_id IN ARRAY p_invoice_ids LOOP
      EXIT WHEN v_remaining <= 0;
      SELECT o.id,
             o.total - COALESCE((SELECT SUM(a.amount_applied)
                                   FROM b2b_payment_allocations a WHERE a.invoice_id = o.id), 0) AS outstanding
        INTO v_inv
        FROM orders o
       WHERE o.id = v_target_id
         AND o.customer_id = p_customer_id
         AND o.order_type = 'b2b'
         AND o.status <> 'voided'
       FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'invalid_target_invoice: %', v_target_id USING ERRCODE = 'P0001';
      END IF;
      IF v_inv.outstanding <= 0 THEN
        RAISE EXCEPTION 'target_invoice_already_settled: %', v_target_id USING ERRCODE = 'P0001';
      END IF;
      v_apply := LEAST(v_inv.outstanding, v_remaining);
      INSERT INTO b2b_payment_allocations (payment_id, invoice_id, amount_applied)
        VALUES (v_payment_id, v_target_id, v_apply);
      IF v_apply >= v_inv.outstanding THEN
        UPDATE orders SET paid_at = p_paid_at, status = 'paid' WHERE id = v_target_id;
        v_fully := TRUE;
      ELSE
        v_fully := FALSE;
      END IF;
      v_alloc_json := v_alloc_json || jsonb_build_object(
        'invoice_id', v_target_id, 'amount_applied', v_apply, 'fully_settled', v_fully);
      v_remaining := v_remaining - v_apply;
    END LOOP;
  END IF;

  -- FIFO sur le reliquat : même prédicat de statut que la boucle ciblée.
  FOR v_inv IN
    SELECT o.id,
           o.total - COALESCE((SELECT SUM(a.amount_applied)
                                 FROM b2b_payment_allocations a WHERE a.invoice_id = o.id), 0) AS outstanding
      FROM orders o
     WHERE o.customer_id = p_customer_id
       AND o.order_type  = 'b2b'
       AND o.status      <> 'voided'
     ORDER BY o.created_at ASC
     FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    CONTINUE WHEN v_inv.outstanding <= 0;
    CONTINUE WHEN EXISTS (SELECT 1 FROM b2b_payment_allocations a
                           WHERE a.payment_id = v_payment_id AND a.invoice_id = v_inv.id);
    v_apply := LEAST(v_inv.outstanding, v_remaining);
    INSERT INTO b2b_payment_allocations (payment_id, invoice_id, amount_applied)
      VALUES (v_payment_id, v_inv.id, v_apply);
    IF v_apply >= v_inv.outstanding THEN
      UPDATE orders SET paid_at = p_paid_at, status = 'paid' WHERE id = v_inv.id;
      v_fully := TRUE;
    ELSE
      v_fully := FALSE;
    END IF;
    v_alloc_json := v_alloc_json || jsonb_build_object(
      'invoice_id', v_inv.id, 'amount_applied', v_apply, 'fully_settled', v_fully);
    v_remaining := v_remaining - v_apply;
  END LOOP;

  -- Refuser plutôt que perdre : un reliquat que plus aucune facture ne peut
  -- absorber annule tout (JE, paiement, allocations, cache).
  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'payment_not_fully_allocated (unallocated: %, amount: %)',
      v_remaining, p_amount
      USING ERRCODE = 'P0011',
            DETAIL  = jsonb_build_object(
              'unallocated',     v_remaining,
              'allocated_total', p_amount - v_remaining,
              'allocations',     v_alloc_json
            )::text;
  END IF;

  -- Dernière règle : l'objet justificatif doit être déposé. Le refus annule
  -- toutes les écritures ci-dessus ; le back-office dépose alors le fichier,
  -- sachant que le reste de la demande est valide, puis rejoue la même clé.
  -- (Seul le numéro BP tiré de b2b_payment_seq est consommé.)
  IF v_proof_path IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM storage.objects o
                      WHERE o.bucket_id = 'b2b-payment-proofs' AND o.name = v_proof_path) THEN
    RAISE EXCEPTION 'proof_not_found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE b2b_payments SET allocation = v_alloc_json WHERE id = v_payment_id;

  v_result := jsonb_build_object(
    'payment_id',             v_payment_id,
    'payment_number',         v_payment_number,
    'allocations',            v_alloc_json,
    'allocation',             v_alloc_json,
    'allocated_total',        p_amount - v_remaining,
    'unallocated',            v_remaining,
    'je_id',                  v_je_id,
    'customer_balance_after', v_balance_after,
    'proof_path',             v_proof_path,
    'idempotent_replay',      FALSE,
    'voided',                 FALSE
  );

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_profile_id, 'b2b.payment.recorded', 'b2b_payments', v_payment_id,
    jsonb_build_object(
      'amount', p_amount, 'method', p_method::text, 'customer_id', p_customer_id,
      'balance_before', v_balance_before, 'balance_after', v_balance_after,
      'allocation', v_alloc_json, 'je_id', v_je_id, 'payment_number', v_payment_number,
      'rpc_version', 'v8', 'store_credit_ledger_id', v_sc_ledger_id,
      'store_credit_balance_before', CASE WHEN p_method = 'store_credit' THEN v_sc_before END,
      'store_credit_balance_after', v_sc_after, 'proof_path', v_proof_path,
      'backdate_confirmed', (v_paid_day < v_today - 30), 'result', v_result
    )
  );

  RETURN v_result;
EXCEPTION WHEN unique_violation THEN
  -- Défense complémentaire : aucun débit/JE de cette tentative ne survit au
  -- rollback du bloc. Ne masquer que le conflit de SA clé métier, et seulement
  -- pour la même demande.
  IF p_idempotency_key IS NULL THEN RAISE; END IF;
  SELECT * INTO v_existing_row FROM b2b_payments WHERE idempotency_key = p_idempotency_key LIMIT 1;
  IF NOT FOUND THEN RAISE; END IF;
  IF v_existing_row.customer_id IS DISTINCT FROM p_customer_id
     OR v_existing_row.amount IS DISTINCT FROM p_amount
     OR v_existing_row.method IS DISTINCT FROM p_method THEN
    RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
  END IF;
  SELECT a.metadata->'result' INTO v_result
    FROM audit_logs a
   WHERE a.entity_id = v_existing_row.id AND a.action = 'b2b.payment.recorded'
   LIMIT 1;
  IF v_result IS NULL THEN RAISE; END IF;
  RETURN v_result || jsonb_build_object('idempotent_replay', TRUE,
                                        'voided', v_existing_row.voided_at IS NOT NULL);
END $function$;

DROP FUNCTION public.record_b2b_payment_v7(uuid, numeric, payment_method, text, timestamp with time zone, text, uuid, uuid[]);

REVOKE ALL ON FUNCTION public.record_b2b_payment_v8(uuid, numeric, payment_method, text, timestamp with time zone, text, uuid, uuid[], text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_b2b_payment_v8(uuid, numeric, payment_method, text, timestamp with time zone, text, uuid, uuid[], text, boolean) TO authenticated, service_role;

-- 6. void_b2b_payment_v1 -------------------------------------------------------
CREATE FUNCTION public.void_b2b_payment_v1(
  p_payment_id uuid,
  p_reason text,
  p_manager_pin text,
  p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid             uuid := auth.uid();
  v_profile_id      uuid;
  v_reason          text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_today           date := CURRENT_DATE;
  v_existing        audit_logs%ROWTYPE;
  v_customer_id     uuid;
  v_pay             b2b_payments%ROWTYPE;
  v_orig            journal_entries%ROWTYPE;
  v_balance_before  numeric(14,2);
  v_balance_after   numeric(14,2);
  v_sc_ledger_id    uuid;
  v_sc_after        numeric(14,2);
  v_snapshot        jsonb;
  v_inv             record;
  v_outstanding     numeric(14,2);
  v_reopened        uuid[] := ARRAY[]::uuid[];
  v_void_je_id      uuid;
  v_entry_no        text;
  v_result          jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO v_profile_id
    FROM user_profiles WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(v_uid, 'b2b.payment.void') THEN
    RAISE EXCEPTION 'permission_denied: b2b.payment.void' USING ERRCODE = 'P0003';
  END IF;

  IF p_payment_id IS NULL OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = 'P0001';
  END IF;
  -- Motif exploitable : 10 à 1000 caractères dont une lettre (comme l'annulation de commande).
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 1000
     OR v_reason !~ '[[:alpha:]]' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;

  -- Rejeu : même clé = même annulation ; une autre cible est refusée.
  PERFORM pg_advisory_xact_lock(hashtextextended('b2b-payment-void:' || p_idempotency_key::text, 0));
  SELECT * INTO v_existing FROM audit_logs
   WHERE action = 'b2b.payment.voided'
     AND metadata->>'idempotency_key' = p_idempotency_key::text
   LIMIT 1;
  IF FOUND THEN
    IF v_existing.entity_id IS DISTINCT FROM p_payment_id THEN
      RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
    END IF;
    RETURN (v_existing.metadata->'result') || jsonb_build_object('idempotent_replay', TRUE);
  END IF;

  -- Un PIN faux se RETOURNE au lieu de lever : le compteur de verrouillage
  -- incrémenté par _verify_pin_with_lockout doit survivre à la réponse.
  IF NOT public._verify_pin_with_lockout(v_profile_id, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  -- Même ordre de verrous que le règlement : client, paiement, factures.
  SELECT customer_id INTO v_customer_id FROM b2b_payments WHERE id = p_payment_id;
  IF v_customer_id IS NULL THEN
    RAISE EXCEPTION 'payment_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT b2b_current_balance INTO v_balance_before
    FROM customers WHERE id = v_customer_id FOR UPDATE;
  SELECT * INTO v_pay FROM b2b_payments WHERE id = p_payment_id FOR UPDATE;
  IF v_pay.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'payment_already_voided' USING ERRCODE = 'P0001';
  END IF;
  IF v_pay.journal_entry_id IS NULL THEN
    RAISE EXCEPTION 'payment_without_journal_entry' USING ERRCODE = 'P0001';
  END IF;

  -- Les règlements importés suivent leur propre circuit de correction.
  IF EXISTS (SELECT 1 FROM historical_import_allocations h WHERE h.native_payment_id = p_payment_id)
     OR EXISTS (SELECT 1 FROM b2b_payment_allocations a JOIN orders o ON o.id = a.invoice_id
                 WHERE a.payment_id = p_payment_id AND o.financial_import_document_id IS NOT NULL) THEN
    RAISE EXCEPTION 'financial_import_requires_dedicated_workflow' USING ERRCODE = 'P0003';
  END IF;

  SELECT * INTO v_orig FROM journal_entries WHERE id = v_pay.journal_entry_id FOR UPDATE;
  IF v_orig.status NOT IN ('posted', 'locked') THEN
    RAISE EXCEPTION 'journal_entry_not_posted' USING ERRCODE = 'P0001';
  END IF;

  -- Rapprochement bancaire : défaire d'abord le rapprochement, jamais l'inverse.
  IF EXISTS (
    SELECT 1 FROM journal_entry_lines l
     WHERE l.journal_entry_id = v_pay.journal_entry_id
       AND (EXISTS (SELECT 1 FROM bank_reconciliation_gl_claims g WHERE g.gl_line_id = l.id)
         OR EXISTS (SELECT 1 FROM bank_reconciliation_clearing_claims c WHERE c.gl_line_id = l.id)
         OR EXISTS (SELECT 1 FROM bank_reconciliation_net_fee_claims n WHERE n.gl_line_id = l.id))) THEN
    RAISE EXCEPTION 'payment_reconciled_unmatch_first' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM journal_entry_lines l JOIN bank_reconciliation_transit t ON t.gl_line_id = l.id
              WHERE l.journal_entry_id = v_pay.journal_entry_id) THEN
    RAISE EXCEPTION 'payment_in_bank_transit_unmark_first' USING ERRCODE = 'P0001';
  END IF;

  -- Espèces : les sorties du coffre non déposé (dépôt en banque, transfert vers
  -- le coffre-fort ou la petite caisse, retrait) sont enregistrées en masse par
  -- record_cash_wallet_movement, sans lien vers un règlement. Dès qu'une telle
  -- sortie du compte qui a reçu l'espèce est enregistrée après le règlement, ou
  -- datée de son jour ou après (règlement rétrodaté), l'espèce a pu partir :
  -- la contre-passation créditerait un coffre qui ne la contient plus.
  IF v_pay.method = 'cash' AND EXISTS (
    SELECT 1
      FROM journal_entries j
      JOIN journal_entry_lines l ON l.journal_entry_id = j.id
     WHERE j.reference_type = 'cash_movement'
       AND j.status IN ('posted', 'locked')
       AND l.credit > 0
       AND l.account_id IN (SELECT p.account_id FROM journal_entry_lines p
                             WHERE p.journal_entry_id = v_pay.journal_entry_id AND p.debit > 0)
       AND (j.created_at >= v_pay.created_at OR j.entry_date >= v_pay.paid_at::date)) THEN
    RAISE EXCEPTION 'cash_already_deposited' USING ERRCODE = 'P0001';
  END IF;

  -- La contre-passation est datée du jour : période ouverte exigée, et pas de
  -- ligne neuve dans un rapprochement bancaire déjà finalisé (réserve ADR-048).
  PERFORM check_fiscal_period_open(v_today);
  IF EXISTS (SELECT 1 FROM bank_reconciliations r
               JOIN journal_entry_lines l ON l.account_id = r.account_id
              WHERE l.journal_entry_id = v_pay.journal_entry_id
                AND r.status = 'finalized'
                AND v_today BETWEEN r.period_start AND r.period_end) THEN
    RAISE EXCEPTION 'bank_period_finalized' USING ERRCODE = 'P0001';
  END IF;

  -- Instantané des allocations, puis retrait et réouverture des factures.
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'allocation_id', a.id, 'invoice_id', a.invoice_id,
           'amount_applied', a.amount_applied, 'created_at', a.created_at)
           ORDER BY a.invoice_id), '[]'::jsonb)
    INTO v_snapshot
    FROM b2b_payment_allocations a WHERE a.payment_id = p_payment_id;

  PERFORM o.id FROM orders o
    WHERE o.id IN (SELECT a.invoice_id FROM b2b_payment_allocations a WHERE a.payment_id = p_payment_id)
    ORDER BY o.id FOR UPDATE;

  DELETE FROM b2b_payment_allocations WHERE payment_id = p_payment_id;

  FOR v_inv IN
    SELECT o.id, o.total, o.status
      FROM orders o
     WHERE o.id IN (SELECT (x->>'invoice_id')::uuid FROM jsonb_array_elements(v_snapshot) x)
     ORDER BY o.id
  LOOP
    SELECT v_inv.total - COALESCE(SUM(a.amount_applied), 0) INTO v_outstanding
      FROM b2b_payment_allocations a WHERE a.invoice_id = v_inv.id;
    IF v_outstanding > 0 AND v_inv.status IN ('paid', 'completed') THEN
      UPDATE orders SET status = 'b2b_pending', paid_at = NULL WHERE id = v_inv.id;
      v_reopened := v_reopened || v_inv.id;
    END IF;
  END LOOP;

  -- Contre-passation : lignes inversées de l'écriture du paiement.
  v_entry_no := next_journal_entry_number(v_today);
  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by, metadata
  ) VALUES (
    v_entry_no, v_today,
    'Void of B2B payment ' || v_pay.payment_number || ': ' || left(v_reason, 160),
    'b2b_payment_void', p_payment_id, 'posted', v_orig.total_credit, v_orig.total_debit, v_profile_id,
    jsonb_build_object('reverses', v_orig.id, 'reason', v_reason,
                       'idempotency_key', p_idempotency_key, 'payment_id', p_payment_id)
  ) RETURNING id INTO v_void_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
  SELECT v_void_je_id, l.account_id, l.credit, l.debit,
         'Void: ' || COALESCE(NULLIF(btrim(l.description), ''), v_orig.entry_number)
    FROM journal_entry_lines l
   WHERE l.journal_entry_id = v_orig.id
   ORDER BY l.id;

  UPDATE journal_entries
     SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('reversed_by', v_void_je_id)
   WHERE id = v_orig.id;

  -- Avoir rendu : le règlement par avoir avait débité le solde d'avoir.
  IF v_pay.method = 'store_credit' THEN
    SELECT a.ledger_id, a.balance_after INTO v_sc_ledger_id, v_sc_after
      FROM _apply_store_credit_v1(
        v_customer_id, v_pay.amount, 'refund', 'b2b_payments', p_payment_id,
        NULL, v_profile_id, p_idempotency_key) a;
  END IF;

  v_balance_before := COALESCE(v_balance_before, 0);
  v_balance_after  := v_balance_before + v_pay.amount;
  UPDATE customers SET b2b_current_balance = v_balance_after, updated_at = now()
   WHERE id = v_customer_id;

  UPDATE b2b_payments
     SET voided_at = now(), voided_by = v_profile_id, void_reason = v_reason,
         void_journal_entry_id = v_void_je_id
   WHERE id = p_payment_id;

  v_result := jsonb_build_object(
    'ok',                         true,
    'payment_id',                 p_payment_id,
    'payment_number',             v_pay.payment_number,
    'customer_id',                v_customer_id,
    'void_je_id',                 v_void_je_id,
    'void_entry_number',          v_entry_no,
    'customer_balance_before',    v_balance_before,
    'customer_balance_after',     v_balance_after,
    'released_allocations',       v_snapshot,
    'reopened_invoice_ids',       to_jsonb(v_reopened),
    'store_credit_balance_after', v_sc_after,
    'idempotent_replay',          false
  );

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata, payload)
  VALUES (
    v_profile_id, 'b2b.payment.voided', 'b2b_payments', p_payment_id,
    jsonb_build_object(
      'idempotency_key', p_idempotency_key, 'reason', v_reason,
      'payment_number', v_pay.payment_number, 'customer_id', v_customer_id,
      'amount', v_pay.amount, 'method', v_pay.method::text,
      'original_je_id', v_orig.id, 'void_je_id', v_void_je_id,
      'balance_before', v_balance_before, 'balance_after', v_balance_after,
      'store_credit_ledger_id', v_sc_ledger_id, 'rpc_version', 'v1', 'result', v_result),
    jsonb_build_object('before', jsonb_build_object(
      'allocations', v_snapshot, 'reference', v_pay.reference,
      'paid_at', v_pay.paid_at, 'proof_path', v_pay.proof_path)));

  RETURN v_result;
END $function$;

REVOKE ALL ON FUNCTION public.void_b2b_payment_v1(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_b2b_payment_v1(uuid, text, text, uuid) TO authenticated, service_role;

-- 7. Statut de rapprochement ---------------------------------------------------
CREATE FUNCTION public.get_b2b_payment_reconciliation_v1(p_payment_ids uuid[])
 RETURNS TABLE(
   payment_id            uuid,
   payment_number        text,
   method                payment_method,
   voided                boolean,
   reconciled            boolean,
   in_transit            boolean,
   match_kind            text,
   reconciliation_id     uuid,
   reconciliation_status text,
   bank_line_ids         uuid[],
   bank_transaction_date date,
   bank_amount           numeric,
   bank_reference        text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_permission(auth.uid(), 'b2b.read') THEN
    RAISE EXCEPTION 'permission_denied: b2b.read' USING ERRCODE = 'P0003';
  END IF;
  IF p_payment_ids IS NULL OR cardinality(p_payment_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_payment_ids) > 500 THEN
    RAISE EXCEPTION 'too_many_payment_ids' USING ERRCODE = 'P0001';
  END IF;

  RETURN QUERY
  WITH pay AS (
    SELECT p.id, p.payment_number, p.method, p.voided_at, p.journal_entry_id
      FROM b2b_payments p
     WHERE p.id = ANY (p_payment_ids)
  ),
  lines AS (
    SELECT pay.id AS pid, l.id AS line_id
      FROM pay JOIN journal_entry_lines l ON l.journal_entry_id = pay.journal_entry_id
  ),
  claims AS (
    SELECT ln.pid, 'match'::text AS kind, m.reconciliation_id AS rid, m.bank_line_ids AS bl
      FROM lines ln
      JOIN bank_reconciliation_gl_claims g ON g.gl_line_id = ln.line_id
      JOIN bank_reconciliation_matches m ON m.id = g.match_id AND m.removed_at IS NULL
    UNION ALL
    SELECT ln.pid, 'clearing'::text, e.reconciliation_id, e.bank_line_ids
      FROM lines ln
      JOIN bank_reconciliation_clearing_claims c ON c.gl_line_id = ln.line_id
      JOIN bank_reconciliation_entries e ON e.id = c.bank_entry_id AND e.reversed_at IS NULL
    UNION ALL
    SELECT ln.pid, 'net_fee'::text, e.reconciliation_id, e.bank_line_ids
      FROM lines ln
      JOIN bank_reconciliation_net_fee_claims n ON n.gl_line_id = ln.line_id
      JOIN bank_reconciliation_entries e ON e.id = n.bank_entry_id AND e.reversed_at IS NULL
  ),
  first_claim AS (
    SELECT DISTINCT ON (c.pid) c.pid, c.kind, c.rid, c.bl
      FROM claims c
     ORDER BY c.pid, c.kind
  )
  SELECT pay.id,
         pay.payment_number,
         pay.method,
         pay.voided_at IS NOT NULL,
         fc.pid IS NOT NULL,
         EXISTS (SELECT 1 FROM lines ln JOIN bank_reconciliation_transit t ON t.gl_line_id = ln.line_id
                  WHERE ln.pid = pay.id),
         fc.kind,
         fc.rid,
         r.status,
         fc.bl,
         bl.transaction_date,
         bl.amount,
         bl.reference
    FROM pay
    LEFT JOIN first_claim fc ON fc.pid = pay.id
    LEFT JOIN bank_reconciliations r ON r.id = fc.rid
    LEFT JOIN LATERAL (
      SELECT s.transaction_date, s.amount, s.reference
        FROM bank_statement_lines s
       WHERE s.id = ANY (COALESCE(fc.bl, ARRAY[]::uuid[]))
       ORDER BY s.transaction_date, s.ordinal
       LIMIT 1
    ) bl ON TRUE
   ORDER BY pay.payment_number;
END $function$;

REVOKE ALL ON FUNCTION public.get_b2b_payment_reconciliation_v1(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_b2b_payment_reconciliation_v1(uuid[]) TO authenticated, service_role;

-- 8. Rapprochement bancaire : paire paiement annulé / contre-passation ---------
-- Helper interne non versionné (même signature, droits conservés) : corps live
-- repris tel quel, plus l'exclusion de la paire. Les deux écritures se
-- compensent ; aucune des deux ne peut être rapprochée puisque
-- void_b2b_payment_v1 refuse un paiement rapproché ou en transit. Leur
-- contrepartie (_bank_gl_counterparty_v1) n'est appelée que sur les lignes
-- effectives : elle n'a pas à connaître 'b2b_payment_void'.
CREATE OR REPLACE FUNCTION public._bank_gl_effective(p_status text, p_reference_type text, p_reference_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT p_status IN ('posted','locked') AND NOT (p_reference_type IS NOT DISTINCT FROM 'sale_void'
  AND EXISTS(SELECT 1 FROM public.journal_entries jr JOIN public.refunds rf ON rf.id=jr.reference_id
   WHERE jr.reference_type='sale_refund' AND rf.order_id=p_reference_id))
  AND NOT (coalesce(p_reference_type IN ('b2b_payment','b2b_payment_void'), false)
  AND EXISTS(SELECT 1 FROM public.b2b_payments bp WHERE bp.id=p_reference_id AND bp.voided_at IS NOT NULL));
$function$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
