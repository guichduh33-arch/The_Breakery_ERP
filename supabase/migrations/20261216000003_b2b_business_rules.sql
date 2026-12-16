-- Lot B de l'audit du parcours B2B (2026-12-16) : règles métier.
--
-- 5. adjust_b2b_balance v4 -> v5 : un ajustement qui DIMINUE la créance est
--    imputé sur les factures ouvertes (la plus ancienne d'abord) et refusé s'il
--    dépasse leur reste dû. reconcile_b2b_balance_v1 compare le cache client au
--    reste dû des factures : sans imputation, chaque passage en perte créait un
--    écart. Conception retenue : table b2b_balance_adjustments (une ligne par
--    ajustement) et allocation portée soit par un paiement, soit par un
--    ajustement (colonne adjustment_id, contrainte « exactement un des deux »).
--    Les lecteurs qui somment les allocations par facture (view_b2b_invoices,
--    get_ar_aging_v2, get_pos_b2b_debts_v4, règlement FIFO) voient ainsi la
--    facture soldée ; ceux qui joignent b2b_payments (DSO) l'ignorent.
--    Un ajustement qui AUGMENTE la créance n'a aucune facture support et
--    casserait l'invariant « solde client = reste dû des factures » : il est
--    refusé (`adjustment_increase_not_supported`) tant que la règle métier
--    n'est pas tranchée par le propriétaire. Une créance supplémentaire passe
--    par une commande B2B.
-- 6. cancel_b2b_order v6 -> v7 : PIN obligatoire vérifié avec verrouillage,
--    motif d'au moins 10 caractères contenant une lettre ; une facture imputée
--    par un ajustement (`order_has_adjustments`) se distingue d'une facture
--    réglée par un paiement (`order_has_payments`).
-- 7. create_b2b_order v11 -> v12 : une clé d'idempotence rejouée avec un autre
--    client ou un autre panier est refusée (`idempotency_key_reused`).
--    L'empreinte de la demande est conservée dans l'audit de création ; les
--    commandes antérieures, sans empreinte, ne vérifient que le client.
-- 10 (partie). validate_b2b_credit_limit v1 -> v2 avec contrôle de permission
--    (b2b.order.create ou b2b.read) ; edit_b2b_order v4 -> v5 n'en change que
--    l'appel. Les deux appelants de v1 sont remplacés dans cette migration.

-- 1. Ajustements de solde ------------------------------------------------------
CREATE TABLE public.b2b_balance_adjustments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id        uuid NOT NULL REFERENCES public.customers(id),
  delta              numeric(14,2) NOT NULL CHECK (delta < 0),
  reason             text NOT NULL CHECK (length(btrim(reason)) >= 3),
  journal_entry_id   uuid NOT NULL REFERENCES public.journal_entries(id),
  created_by         uuid NOT NULL REFERENCES public.user_profiles(id),
  second_approver_id uuid REFERENCES public.user_profiles(id),
  idempotency_key    uuid UNIQUE,
  allocation         jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX b2b_balance_adjustments_customer_idx
  ON public.b2b_balance_adjustments (customer_id, created_at);

COMMENT ON TABLE public.b2b_balance_adjustments IS
  'Ajustements de créance B2B (adjust_b2b_balance_v5+) : uniquement des baisses, imputées sur les factures ouvertes via b2b_payment_allocations.adjustment_id.';

ALTER TABLE public.b2b_balance_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.b2b_balance_adjustments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.b2b_balance_adjustments TO authenticated;
GRANT ALL ON public.b2b_balance_adjustments TO service_role;

CREATE POLICY b2b_balance_adjustments_read ON public.b2b_balance_adjustments
  FOR SELECT TO authenticated
  USING (public.has_permission((SELECT auth.uid()), 'b2b.read'));
CREATE POLICY pin_session_required ON public.b2b_balance_adjustments AS RESTRICTIVE
  FOR ALL TO authenticated
  USING ((SELECT public.request_has_active_pin_session_v1()))
  WITH CHECK ((SELECT public.request_has_active_pin_session_v1()));

-- 2. Allocation portée par un paiement OU par un ajustement -------------------
ALTER TABLE public.b2b_payment_allocations
  ALTER COLUMN payment_id DROP NOT NULL,
  ADD COLUMN adjustment_id uuid REFERENCES public.b2b_balance_adjustments(id) ON DELETE RESTRICT,
  ADD CONSTRAINT b2b_payment_allocations_source_xor
    CHECK (num_nonnulls(payment_id, adjustment_id) = 1),
  ADD CONSTRAINT b2b_payment_allocations_adjustment_invoice_key
    UNIQUE (adjustment_id, invoice_id);

COMMENT ON COLUMN public.b2b_payment_allocations.adjustment_id IS
  'Imputation d''un ajustement de créance (b2b_balance_adjustments) ; exclusif de payment_id.';

-- Invariant : une baisse est imputée en totalité, une hausse ne l'est jamais.
CREATE FUNCTION public.fn_check_b2b_adjustment_allocated()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids       uuid[];
  v_id        uuid;
  v_delta     numeric(14,2);
  v_expected  numeric(14,2);
  v_allocated numeric(14,2);
BEGIN
  IF TG_TABLE_NAME = 'b2b_balance_adjustments' THEN
    v_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'DELETE' THEN
    v_ids := ARRAY[OLD.adjustment_id];
  ELSIF TG_OP = 'UPDATE' THEN
    v_ids := ARRAY[NEW.adjustment_id, OLD.adjustment_id];
  ELSE
    v_ids := ARRAY[NEW.adjustment_id];
  END IF;

  FOREACH v_id IN ARRAY v_ids LOOP
    CONTINUE WHEN v_id IS NULL;
    SELECT delta INTO v_delta FROM b2b_balance_adjustments WHERE id = v_id;
    CONTINUE WHEN NOT FOUND;
    v_expected := GREATEST(-v_delta, 0);
    SELECT COALESCE(SUM(amount_applied), 0) INTO v_allocated
      FROM b2b_payment_allocations WHERE adjustment_id = v_id;
    IF v_allocated <> v_expected THEN
      RAISE EXCEPTION 'b2b_adjustment_allocation_invariant: adjustment % expected % allocated %',
        v_id, v_expected, v_allocated USING ERRCODE = 'P0011';
    END IF;
  END LOOP;
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.fn_check_b2b_adjustment_allocated() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER trg_b2b_adjustments_allocation_invariant
  AFTER INSERT OR UPDATE ON public.b2b_balance_adjustments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_check_b2b_adjustment_allocated();
CREATE CONSTRAINT TRIGGER trg_b2b_allocations_adjustment_invariant
  AFTER INSERT OR DELETE OR UPDATE ON public.b2b_payment_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.fn_check_b2b_adjustment_allocated();

-- 3. validate_b2b_credit_limit_v2 ---------------------------------------------
CREATE FUNCTION public.validate_b2b_credit_limit_v2(
  p_customer_id  uuid,
  p_order_amount numeric
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid      uuid := auth.uid();
  v_type     customer_type;
  v_limit    numeric(14,2);
  v_balance  numeric(14,2);
  v_avail    numeric(14,2);
  v_exceed   numeric(14,2);
  v_allowed  boolean;
BEGIN
  -- La v1 répondait à tout compte connecté : encours et plafond de n'importe quel client.
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (has_permission(v_uid, 'b2b.order.create') OR has_permission(v_uid, 'b2b.read')) THEN
    RAISE EXCEPTION 'permission_denied: b2b.order.create' USING ERRCODE = 'P0003';
  END IF;
  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'customer_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_order_amount IS NULL OR p_order_amount < 0 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = 'P0001';
  END IF;

  SELECT customer_type, b2b_credit_limit, b2b_current_balance
    INTO v_type, v_limit, v_balance
    FROM customers
   WHERE id = p_customer_id
     AND deleted_at IS NULL
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'customer_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_type <> 'b2b' OR v_limit IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', TRUE,
      'customer_type', v_type::text,
      'current_balance', COALESCE(v_balance, 0),
      'credit_limit', v_limit,
      'available', NULL,
      'would_exceed_by', 0
    );
  END IF;

  v_avail   := v_limit - COALESCE(v_balance, 0);
  v_exceed  := GREATEST(0, COALESCE(v_balance, 0) + p_order_amount - v_limit);
  v_allowed := v_exceed = 0;

  RETURN jsonb_build_object(
    'allowed', v_allowed,
    'customer_type', v_type::text,
    'current_balance', COALESCE(v_balance, 0),
    'credit_limit', v_limit,
    'available', v_avail,
    'would_exceed_by', v_exceed
  );
END $function$;

REVOKE ALL ON FUNCTION public.validate_b2b_credit_limit_v2(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_b2b_credit_limit_v2(uuid, numeric) TO authenticated, service_role;

-- 4. Empreinte d'une demande de création B2B ----------------------------------
-- Client + panier agrégé par produit (quantités sommées, échelle normalisée),
-- indépendante de l'ordre des lignes. NULL si le panier est illisible.
CREATE FUNCTION public._b2b_order_request_fingerprint_v1(p_customer_id uuid, p_items jsonb)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT md5(COALESCE(p_customer_id::text, '') || '|' ||
               COALESCE(string_agg(s.pid::text || ':' || s.qty::text, ',' ORDER BY s.pid), ''))
      FROM (SELECT (x->>'product_id')::uuid AS pid,
                   trim_scale(sum((x->>'quantity')::numeric)) AS qty
              FROM jsonb_array_elements(p_items) x
             GROUP BY 1) s);
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public._b2b_order_request_fingerprint_v1(uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- 5. adjust_b2b_balance_v5 -----------------------------------------------------
CREATE FUNCTION public.adjust_b2b_balance_v5(p_customer_id uuid, p_delta numeric, p_reason text, p_manager_pin text, p_idempotency_key uuid DEFAULT NULL::uuid, p_approver_id uuid DEFAULT NULL::uuid, p_approver_pin text DEFAULT NULL::text)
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
  v_existing_adj    b2b_balance_adjustments%ROWTYPE;
  v_audit_id        BIGINT;
  v_amt             NUMERIC(14,2);
  v_ar_id           UUID;
  v_adj_account_id  UUID;
  v_adjustment_id   UUID;
  v_je_id           UUID;
  v_entry_no        TEXT;
  v_now             TIMESTAMPTZ := now();
  v_approved        BOOLEAN := false;
  v_open_total      NUMERIC(14,2);
  v_remaining       NUMERIC(14,2);
  v_apply           NUMERIC(14,2);
  v_inv             RECORD;
  v_alloc_json      JSONB := '[]'::jsonb;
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
  -- Un PIN faux se RETOURNE : le compteur de verrouillage doit survivre à la réponse.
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
    -- Sérialiser les retries d'une même clé avant toute lecture.
    PERFORM pg_advisory_xact_lock(hashtextextended('b2b-adjust:' || p_idempotency_key::text, 0));
    SELECT * INTO v_existing_adj
      FROM b2b_balance_adjustments WHERE idempotency_key = p_idempotency_key;
    IF FOUND AND (v_existing_adj.customer_id IS DISTINCT FROM p_customer_id
                  OR v_existing_adj.delta IS DISTINCT FROM p_delta) THEN
      RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
    END IF;
    -- Rejeu : ajustements v5 (table) comme historiques v4 (audit seul).
    SELECT id, metadata INTO v_existing_log_id, v_existing_meta
      FROM audit_logs
     WHERE action = 'b2b.balance.adjusted'
       AND metadata ? 'idempotency_key'
       AND metadata->>'idempotency_key' = p_idempotency_key::text
     LIMIT 1;
    IF FOUND THEN
      IF (v_existing_meta->>'customer_id')::uuid IS DISTINCT FROM p_customer_id
         OR (v_existing_meta->>'delta')::numeric IS DISTINCT FROM p_delta THEN
        RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
      END IF;
      RETURN jsonb_build_object(
        'customer_id',       (v_existing_meta->>'customer_id')::uuid,
        'balance_before',    (v_existing_meta->>'balance_before')::numeric,
        'balance_after',     (v_existing_meta->>'balance_after')::numeric,
        'delta',             (v_existing_meta->>'delta')::numeric,
        'je_id',             NULLIF(v_existing_meta->>'je_id','')::uuid,
        'adjustment_id',     NULLIF(v_existing_meta->>'adjustment_id','')::uuid,
        'allocations',       COALESCE(v_existing_meta->'allocations', '[]'::jsonb),
        'audit_log_id',      v_existing_log_id,
        'idempotent_replay', TRUE
      );
    END IF;
  END IF;

  -- Une hausse n'a aucune facture support : refusée (règle métier non tranchée).
  -- Contrôlée après le rejeu pour qu'une hausse v4 historique se rejoue encore.
  IF p_delta > 0 THEN
    RAISE EXCEPTION 'adjustment_increase_not_supported' USING ERRCODE = 'P0001';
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

  v_amt := abs(p_delta);

  -- Une baisse s'impute sur les factures ouvertes : jamais au-delà de leur reste dû.
  IF p_delta < 0 THEN
    SELECT COALESCE(SUM(o.total - COALESCE((SELECT SUM(a.amount_applied)
                                              FROM b2b_payment_allocations a
                                             WHERE a.invoice_id = o.id), 0)), 0)
      INTO v_open_total
      FROM orders o
     WHERE o.customer_id = p_customer_id
       AND o.order_type  = 'b2b'
       AND o.status      <> 'voided';
    -- Les factures sans reste dû comptent pour zéro ; un trop-perçu n'existe pas (invariant).
    IF v_amt > v_open_total THEN
      RAISE EXCEPTION 'adjustment_exceeds_open_invoices (open: %, amount: %)', v_open_total, v_amt
        USING ERRCODE = 'P0011';
    END IF;
  END IF;

  v_ar_id          := resolve_mapping_account('B2B_AR');
  v_adj_account_id := resolve_mapping_account('B2B_AR_ADJUSTMENT');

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
    (v_je_id, v_ar_id,          GREATEST(p_delta, 0::numeric),  GREATEST(-p_delta, 0::numeric), 'AR B2B adjustment'),
    (v_je_id, v_adj_account_id, GREATEST(-p_delta, 0::numeric), GREATEST(p_delta, 0::numeric),  'AR B2B write-off / recovery');

  INSERT INTO b2b_balance_adjustments (
    customer_id, delta, reason, journal_entry_id, created_by, second_approver_id, idempotency_key
  ) VALUES (
    p_customer_id, p_delta, p_reason, v_je_id, v_profile_id,
    CASE WHEN v_approved THEN p_approver_id END, p_idempotency_key
  ) RETURNING id INTO v_adjustment_id;

  UPDATE journal_entries SET reference_id = v_adjustment_id WHERE id = v_je_id;

  IF p_delta < 0 THEN
    v_remaining := v_amt;
    -- FIFO : la facture la plus ancienne d'abord, même ordre que le règlement.
    FOR v_inv IN
      SELECT o.id,
             o.total - COALESCE((SELECT SUM(a.amount_applied)
                                   FROM b2b_payment_allocations a WHERE a.invoice_id = o.id), 0) AS outstanding
        FROM orders o
       WHERE o.customer_id = p_customer_id
         AND o.order_type  = 'b2b'
         AND o.status      <> 'voided'
       ORDER BY o.created_at ASC, o.id ASC
       FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      CONTINUE WHEN v_inv.outstanding <= 0;
      v_apply := LEAST(v_inv.outstanding, v_remaining);
      INSERT INTO b2b_payment_allocations (adjustment_id, invoice_id, amount_applied)
        VALUES (v_adjustment_id, v_inv.id, v_apply);
      IF v_apply >= v_inv.outstanding THEN
        UPDATE orders SET paid_at = v_now, status = 'paid' WHERE id = v_inv.id;
      END IF;
      v_alloc_json := v_alloc_json || jsonb_build_object(
        'invoice_id', v_inv.id, 'amount_applied', v_apply,
        'fully_settled', v_apply >= v_inv.outstanding);
      v_remaining := v_remaining - v_apply;
    END LOOP;
    IF v_remaining > 0 THEN
      RAISE EXCEPTION 'adjustment_exceeds_open_invoices (open: %, amount: %)',
        v_amt - v_remaining, v_amt USING ERRCODE = 'P0011';
    END IF;
    UPDATE b2b_balance_adjustments SET allocation = v_alloc_json WHERE id = v_adjustment_id;
  END IF;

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
      'adjustment_id',   v_adjustment_id,
      'allocations',     v_alloc_json,
      'second_approver_id', CASE WHEN v_approved THEN p_approver_id END,
      'rpc_version',     'v5'
    )
  ) RETURNING id INTO v_audit_id;

  RETURN jsonb_build_object(
    'customer_id',       p_customer_id,
    'balance_before',    v_balance_before,
    'balance_after',     v_balance_after,
    'delta',             p_delta,
    'je_id',             v_je_id,
    'adjustment_id',     v_adjustment_id,
    'allocations',       v_alloc_json,
    'audit_log_id',      v_audit_id,
    'idempotent_replay', FALSE
  );
END $function$;

REVOKE ALL ON FUNCTION public.adjust_b2b_balance_v5(uuid, numeric, text, text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_b2b_balance_v5(uuid, numeric, text, text, uuid, uuid, text) TO authenticated, service_role;

-- 6. create_b2b_order_v12, edit_b2b_order_v5, cancel_b2b_order_v7 ---------
-- Corps repris du live (pg_get_functiondef, identique au fichier de migration
-- d'origine), seules les modifications décrites en tête changent.
CREATE OR REPLACE FUNCTION public.create_b2b_order_v12(p_customer_id uuid, p_items jsonb, p_notes text DEFAULT NULL::text, p_delivery_date date DEFAULT NULL::date, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid               UUID := auth.uid();
  v_profile_id        UUID;
  v_customer_type     customer_type;
  v_balance_before    NUMERIC(14,2);
  v_balance_after     NUMERIC(14,2);
  v_existing_id       UUID;
  v_order_id          UUID;
  v_order_number      TEXT;
  v_invoice_number    TEXT;
  v_seq_number        INTEGER;
  v_items_total       NUMERIC(14,2) := 0;
  v_item              JSONB;
  v_product           RECORD;
  v_product_id        UUID;
  v_quantity          NUMERIC(10,3);
  v_unit_price        NUMERIC(14,2);
  v_line_total        NUMERIC(14,2);
  v_credit_check      JSONB;
  v_je_id             UUID;
  v_entry_no          TEXT;
  v_ar_id             UUID;
  v_revenue_id        UUID;
  v_now               TIMESTAMPTZ := now();
  v_fingerprint       TEXT;
  v_existing_customer UUID;
  v_existing_type     TEXT;
  v_stored_fp         TEXT;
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

  IF NOT has_permission(v_uid, 'b2b.order.create') THEN
    RAISE EXCEPTION 'permission_denied: b2b.order.create' USING ERRCODE = 'P0003';
  END IF;

  v_fingerprint := _b2b_order_request_fingerprint_v1(p_customer_id, p_items);

  IF p_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('b2b-create:'||p_idempotency_key::text,0));
    SELECT id INTO v_existing_id
      FROM orders
     WHERE idempotency_key = p_idempotency_key
     LIMIT 1;
    IF v_existing_id IS NOT NULL THEN
      -- Une clé ne rejoue que la même demande : autre client ou autre panier = refus.
      -- Les commandes antérieures à la v12 n'ont pas d'empreinte : client seul vérifié.
      SELECT customer_id, order_type::text INTO v_existing_customer, v_existing_type
        FROM orders WHERE id = v_existing_id;
      SELECT metadata->>'request_fingerprint' INTO v_stored_fp
        FROM audit_logs
       WHERE action = 'b2b.order.created' AND entity_type = 'orders' AND entity_id = v_existing_id
       ORDER BY id LIMIT 1;
      IF v_existing_type IS DISTINCT FROM 'b2b'
         OR v_existing_customer IS DISTINCT FROM p_customer_id
         OR (v_stored_fp IS NOT NULL AND v_stored_fp IS DISTINCT FROM v_fingerprint) THEN
        RAISE EXCEPTION 'idempotency_key_reused' USING ERRCODE = 'P0001';
      END IF;
      RETURN (
        SELECT jsonb_build_object(
          'order_id',          o.id,
          'order_number',      o.order_number,
          'invoice_number',    o.invoice_number,
          'total',             o.total,
          'credit_after',      c.b2b_current_balance,
          'je_id',             (SELECT id FROM journal_entries
                                 WHERE reference_type = 'b2b_order'
                                   AND reference_id   = o.id LIMIT 1),
          'idempotent_replay', TRUE
        )
        FROM orders o
        JOIN customers c ON c.id = o.customer_id
        WHERE o.id = v_existing_id
      );
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'items_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT customer_type INTO v_customer_type
    FROM customers
   WHERE id = p_customer_id AND deleted_at IS NULL
   LIMIT 1;

  IF v_customer_type IS NULL THEN
    RAISE EXCEPTION 'customer_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_customer_type <> 'b2b' THEN
    RAISE EXCEPTION 'customer_not_b2b' USING ERRCODE = 'P0001';
  END IF;



  PERFORM id FROM public.customers WHERE id=p_customer_id FOR UPDATE;
  PERFORM p.id FROM public.products p WHERE p.id IN
    (SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(p_items) x) ORDER BY p.id FOR UPDATE;
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO v_product
      FROM products
     WHERE id = (v_item->>'product_id')::uuid
     FOR UPDATE;

    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'product_not_found: %', v_item->>'product_id'
        USING ERRCODE = 'P0002';
    END IF;

    v_quantity   := (v_item->>'quantity')::numeric;
    -- S69: server resolves the line price (negotiated > category > retail); client value ignored.
    v_unit_price := _resolve_b2b_line_price_v1(p_customer_id, v_product.id);

    IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity::text IN ('NaN','Infinity','-Infinity') THEN
      RAISE EXCEPTION 'invalid_quantity for product %', v_product.name
        USING ERRCODE = 'P0001';
    END IF;
    IF v_unit_price IS NULL OR v_unit_price < 0 THEN
      RAISE EXCEPTION 'price_unresolved for product %', v_product.name
        USING ERRCODE = 'P0002';
    END IF;

    v_line_total  := round_idr(v_unit_price * v_quantity);
    v_items_total := v_items_total + v_line_total;
  END LOOP;

  IF v_items_total <= 0 THEN
    RAISE EXCEPTION 'invalid_total' USING ERRCODE = 'P0001';
  END IF;

  PERFORM check_fiscal_period_open(v_now::date);

  INSERT INTO order_sequences (date, last_number)
    VALUES (CURRENT_DATE, 1)
    ON CONFLICT (date) DO UPDATE
      SET last_number = order_sequences.last_number + 1
    RETURNING last_number INTO v_seq_number;

  -- Numérotation par origine : BO<DDMMYYYY><NNN>, séquence quotidienne partagée
  -- entre toutes les portes. La référence de facturation reste invoice_number.
  v_order_number := 'BO' || to_char(CURRENT_DATE, 'DDMMYYYY') || LPAD(v_seq_number::text, 3, '0');

  SELECT b2b_current_balance INTO v_balance_before
    FROM customers
   WHERE id = p_customer_id
   FOR UPDATE;
  v_balance_before := COALESCE(v_balance_before, 0);

  v_credit_check := validate_b2b_credit_limit_v2(p_customer_id, v_items_total);
  IF (v_credit_check->>'allowed')::boolean = FALSE THEN
    RAISE EXCEPTION 'credit_limit_exceeded: %', v_credit_check::text
      USING ERRCODE = 'P0011',
            DETAIL  = v_credit_check::text;
  END IF;

  v_balance_after  := v_balance_before + v_items_total;

  v_invoice_number := _next_b2b_invoice_number_v1();

  -- 2026-09-08 (finding n°4) : `pickup_date` et `notes` sont enfin écrits. NULLIF(trim())
  -- pour ne pas stocker une chaîne vide quand l'opérateur laisse le champ intact.
  INSERT INTO orders (
    order_number, invoice_number, session_id, served_by, order_type, status,
    subtotal, tax_amount, total,
    customer_id, idempotency_key, paid_at, created_at,
    pickup_date, notes
  ) VALUES (
    v_order_number, v_invoice_number, NULL, v_profile_id, 'b2b', 'b2b_pending',
    v_items_total, 0, v_items_total,
    p_customer_id, p_idempotency_key, NULL, v_now,
    p_delivery_date, NULLIF(trim(COALESCE(p_notes, '')), '')
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity   := (v_item->>'quantity')::numeric;
    -- S69: same server-resolved price used for the recorded line.
    v_unit_price := _resolve_b2b_line_price_v1(p_customer_id, v_product_id);
    v_line_total := round_idr(v_unit_price * v_quantity);

    INSERT INTO order_items (
      order_id, product_id, name_snapshot, unit_price, quantity, line_total
    )
    SELECT
      v_order_id, p.id, p.name, v_unit_price, v_quantity, v_line_total
    FROM products p WHERE p.id = v_product_id;

  END LOOP;

  v_ar_id      := resolve_mapping_account('B2B_AR');
  v_revenue_id := resolve_mapping_account('SALE_B2B_REVENUE');
  v_entry_no   := next_journal_entry_number(v_now::date);

  INSERT INTO journal_entries (
    entry_number, entry_date, description, reference_type, reference_id,
    status, total_debit, total_credit, created_by
  ) VALUES (
    v_entry_no, v_now::date,
    'B2B order ' || v_order_number, 'b2b_order', v_order_id,
    'posted', v_items_total, v_items_total, v_profile_id
  ) RETURNING id INTO v_je_id;

  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_ar_id,      v_items_total, 0, 'B2B AR — invoice ' || v_order_number),
    (v_je_id, v_revenue_id, 0, v_items_total, 'B2B revenue — ' || v_order_number);

  UPDATE customers
     SET b2b_current_balance = v_balance_after,
         updated_at = now()
   WHERE id = p_customer_id;

  UPDATE public.orders SET recipe_consumption_revision=2 WHERE id=v_order_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_profile_id, 'b2b.order.created', 'orders', v_order_id,
    jsonb_build_object(
      'order_number',   v_order_number,
      'invoice_number', v_invoice_number,
      'customer_id',    p_customer_id,
      'items_total',    v_items_total,
      'balance_before', v_balance_before,
      'balance_after',  v_balance_after,
      'credit_check',   v_credit_check,
      'je_id',          v_je_id,
      'delivery_date',  p_delivery_date,
      'request_fingerprint', v_fingerprint,
      'rpc_version',    'v12-request-fingerprint'
    )
  );

  RETURN jsonb_build_object(
    'order_id',          v_order_id,
    'order_number',      v_order_number,
    'invoice_number',    v_invoice_number,
    'total',             v_items_total,
    'credit_after',      v_balance_after,
    'je_id',             v_je_id,
    'idempotent_replay', FALSE
  );
END $function$;

CREATE OR REPLACE FUNCTION public.edit_b2b_order_v5(p_order_id uuid, p_items jsonb, p_notes text, p_expected_updated_at timestamp with time zone, p_idempotency_key uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
 v_uid uuid := auth.uid();
 v_actor uuid;
 v_customer uuid;
 v_order public.orders%ROWTYPE;
 v_existing public.b2b_order_edit_keys%ROWTYPE;
 v_request jsonb;
 v_before jsonb;
 v_old_notes text;
 v_after jsonb;
 v_lines jsonb := '[]'::jsonb;
 v_line record;
 v_item public.order_items%ROWTYPE;
 v_product public.products%ROWTYPE;
 v_quantity numeric;
 v_price numeric;
 v_total numeric(14,2) := 0;
 v_delta numeric(14,2);
 v_balance numeric(14,2);
 v_credit jsonb;
 v_je uuid;
 v_ar uuid;
 v_revenue uuid;
 v_result jsonb;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE='P0001'; END IF;
 IF NOT public.has_permission(v_uid,'b2b.read') OR NOT public.has_permission(v_uid,'b2b.order.create') THEN
  RAISE EXCEPTION 'permission_denied' USING ERRCODE='P0003';
 END IF;
 SELECT id INTO v_actor FROM public.user_profiles WHERE auth_user_id=v_uid AND deleted_at IS NULL;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE='P0001'; END IF;
 IF p_idempotency_key IS NULL OR p_expected_updated_at IS NULL THEN
  RAISE EXCEPTION 'edit_revision_and_key_required' USING ERRCODE='P0001';
 END IF;
 v_request := jsonb_build_object('order_id',p_order_id,'items',p_items,'notes',p_notes,'revision',p_expected_updated_at);
 PERFORM pg_advisory_xact_lock(hashtextextended('b2b-edit:'||p_idempotency_key::text,0));
 SELECT * INTO v_existing FROM public.b2b_order_edit_keys WHERE idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF v_existing.actor_id<>v_actor OR v_existing.request<>v_request THEN
   RAISE EXCEPTION 'idempotency_key_conflict' USING ERRCODE='P0001';
  END IF;
  RETURN v_existing.result || jsonb_build_object('idempotent_replay',true);
 END IF;

 -- Même ordre de verrous que le règlement : client puis facture.
 SELECT customer_id INTO v_customer FROM public.orders WHERE id=p_order_id AND order_type='b2b';
 IF v_customer IS NULL THEN RAISE EXCEPTION 'b2b_order_not_found' USING ERRCODE='P0002'; END IF;
 SELECT b2b_current_balance INTO v_balance FROM public.customers
  WHERE id=v_customer AND customer_type='b2b' AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'customer_not_found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
 v_old_notes := v_order.notes;
 IF v_order.customer_id IS DISTINCT FROM v_customer OR v_order.status<>'b2b_pending'
    OR v_order.b2b_delivered_at IS NOT NULL OR v_order.paid_at IS NOT NULL THEN
  RAISE EXCEPTION 'order_not_editable' USING ERRCODE='P0001';
 END IF;
 IF EXISTS(SELECT 1 FROM public.b2b_payment_allocations WHERE invoice_id=p_order_id)
    OR EXISTS(SELECT 1 FROM public.order_payments WHERE order_id=p_order_id)
    OR EXISTS(SELECT 1 FROM public.refunds WHERE order_id=p_order_id) THEN
  RAISE EXCEPTION 'order_has_payments' USING ERRCODE='P0011';
 END IF;
 IF v_order.financial_import_document_id IS NOT NULL OR (to_jsonb(v_order)->>'outstanding_at') IS NOT NULL THEN
  RAISE EXCEPTION 'order_requires_dedicated_workflow' USING ERRCODE='P0001';
 END IF;
 IF v_order.updated_at IS DISTINCT FROM p_expected_updated_at THEN
  RAISE EXCEPTION 'order_changed_reload' USING ERRCODE='P0001';
 END IF;
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN
  RAISE EXCEPTION 'items_required' USING ERRCODE='P0001';
 END IF;
 IF jsonb_array_length(p_items)=0 OR jsonb_array_length(p_items)>500 OR length(coalesce(p_notes,''))>10000 THEN
  RAISE EXCEPTION 'invalid_edit_payload' USING ERRCODE='P0001';
 END IF;
 PERFORM public.check_fiscal_period_open(current_date);
 PERFORM id FROM public.order_items WHERE order_id=p_order_id FOR UPDATE;
 -- Le parcours B2B standard ne comporte ni remise, ni combo, ni envoi cuisine.
 IF v_order.tax_amount<>0 OR coalesce(v_order.discount_amount,0)<>0 OR coalesce(v_order.promotion_total,0)<>0
    OR EXISTS(SELECT 1 FROM public.order_items WHERE order_id=p_order_id AND (
      is_cancelled OR is_locked OR sent_to_kitchen_at IS NOT NULL OR kitchen_status<>'pending'
      OR coalesce(modifiers,'[]'::jsonb)<>'[]'::jsonb OR combo_components IS NOT NULL
      OR coalesce(discount_amount,0)<>0 OR is_promo_gift)) THEN
  RAISE EXCEPTION 'order_requires_dedicated_workflow' USING ERRCODE='P0001';
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(oi) ORDER BY oi.id),'[]'::jsonb) INTO v_before
  FROM public.order_items oi WHERE order_id=p_order_id;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(p_items) AS x(id uuid,product_id uuid,quantity numeric)
   WHERE quantity IS NULL OR quantity<=0 OR quantity::text IN ('NaN','Infinity','-Infinity')
      OR quantity<>round(quantity,3) OR quantity>9999999.999 OR product_id IS NULL)
   OR EXISTS(SELECT id FROM jsonb_to_recordset(p_items) AS x(id uuid) WHERE id IS NOT NULL GROUP BY id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'invalid_quantity_or_item' USING ERRCODE='P0001';
 END IF;
 FOR v_line IN SELECT * FROM jsonb_to_recordset(p_items) AS x(id uuid,product_id uuid,quantity numeric) LOOP
  SELECT * INTO v_product FROM public.products WHERE id=v_line.product_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'product_not_found' USING ERRCODE='P0002'; END IF;
  IF v_line.id IS NOT NULL THEN
   SELECT * INTO v_item FROM public.order_items WHERE id=v_line.id AND order_id=p_order_id;
   IF NOT FOUND OR v_item.product_id<>v_line.product_id THEN
    RAISE EXCEPTION 'invalid_order_item' USING ERRCODE='P0001';
   END IF;
   -- Une quantité modifiée conserve le tarif déjà convenu sur la ligne.
   v_price := v_item.unit_price;
  ELSE
   IF NOT v_product.is_active OR v_product.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'product_not_available' USING ERRCODE='P0002';
   END IF;
   v_price := public._resolve_b2b_line_price_v1(v_customer,v_line.product_id);
  END IF;
  IF v_price IS NULL OR v_price<0 THEN RAISE EXCEPTION 'price_unresolved' USING ERRCODE='P0002'; END IF;
  v_quantity := v_line.quantity;
  v_total := v_total + public.round_idr(v_price*v_quantity);
  v_lines := v_lines || jsonb_build_object('id',coalesce(v_line.id,gen_random_uuid()),
   'product_id',v_line.product_id,'quantity',v_quantity,'unit_price',v_price,
   'line_total',public.round_idr(v_price*v_quantity),'name_snapshot',coalesce(v_item.name_snapshot,v_product.name));
  v_item := NULL;
 END LOOP;
 IF v_total<=0 THEN RAISE EXCEPTION 'invalid_total' USING ERRCODE='P0001'; END IF;
 v_delta := v_total-v_order.total;
 IF v_delta>0 THEN
  v_credit := public.validate_b2b_credit_limit_v2(v_customer,v_delta);
  IF NOT (v_credit->>'allowed')::boolean THEN
   RAISE EXCEPTION 'credit_limit_exceeded' USING ERRCODE='P0011';
  END IF;
 END IF;
 IF v_balance+v_delta<0 THEN RAISE EXCEPTION 'balance_underflow' USING ERRCODE='P0011'; END IF;
 DELETE FROM public.order_items oi WHERE order_id=p_order_id
  AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset(v_lines) AS x(id uuid) WHERE x.id=oi.id);
 FOR v_line IN SELECT * FROM jsonb_to_recordset(v_lines)
  AS x(id uuid,product_id uuid,quantity numeric,unit_price numeric,line_total numeric,name_snapshot text) LOOP
  UPDATE public.order_items SET quantity=v_line.quantity,line_total=v_line.line_total WHERE id=v_line.id AND order_id=p_order_id;
  IF NOT FOUND THEN
   INSERT INTO public.order_items(id,order_id,product_id,name_snapshot,quantity,unit_price,line_total)
    VALUES(v_line.id,p_order_id,v_line.product_id,v_line.name_snapshot,v_line.quantity,v_line.unit_price,v_line.line_total);
  END IF;
 END LOOP;
 IF v_delta<>0 THEN
  v_ar := public.resolve_mapping_account('B2B_AR');
  v_revenue := public.resolve_mapping_account('SALE_B2B_REVENUE');
  INSERT INTO public.journal_entries(entry_number,entry_date,description,reference_type,reference_id,
   status,total_debit,total_credit,created_by,metadata)
  VALUES(public.next_journal_entry_number(current_date),current_date,'B2B order edit '||v_order.order_number,
   'b2b_order',p_order_id,'posted',abs(v_delta),abs(v_delta),v_actor,
   jsonb_build_object('movement_type','b2b_edit:'||p_idempotency_key::text)) RETURNING id INTO v_je;
  INSERT INTO public.journal_entry_lines(journal_entry_id,account_id,debit,credit,description) VALUES
   (v_je,v_ar,greatest(v_delta,0),greatest(-v_delta,0),'B2B edit — AR'),
   (v_je,v_revenue,greatest(-v_delta,0),greatest(v_delta,0),'B2B edit — revenue');
  UPDATE public.customers SET b2b_current_balance=v_balance+v_delta,updated_at=now() WHERE id=v_customer;
 END IF;
 UPDATE public.orders SET subtotal=v_total,total=v_total,notes=nullif(trim(p_notes),''),updated_at=now()
  WHERE id=p_order_id RETURNING * INTO v_order;
 SELECT jsonb_agg(to_jsonb(oi) ORDER BY oi.id) INTO v_after FROM public.order_items oi WHERE order_id=p_order_id;
 v_result := jsonb_build_object('order_id',p_order_id,'total',v_total,'updated_at',v_order.updated_at,
  'idempotency_key',p_idempotency_key,'idempotent_replay',false);
 INSERT INTO public.audit_logs(actor_id,action,entity_type,entity_id,metadata,payload)
 VALUES(v_actor,'b2b.order.edited','orders',p_order_id,
  jsonb_build_object('idempotency_key',p_idempotency_key,'je_id',v_je,'total_delta',v_delta),
  jsonb_build_object('before',jsonb_build_object('items',v_before,'notes',v_old_notes),
   'after',jsonb_build_object('items',v_after,'notes',nullif(trim(p_notes),''))));
 INSERT INTO public.b2b_order_edit_keys(idempotency_key,order_id,actor_id,request,result)
  VALUES(p_idempotency_key,p_order_id,v_actor,v_request,v_result);
 RETURN v_result;
EXCEPTION WHEN unique_violation THEN
 SELECT * INTO v_existing FROM public.b2b_order_edit_keys WHERE idempotency_key=p_idempotency_key;
 IF NOT FOUND OR v_existing.actor_id<>v_actor OR v_existing.request<>v_request THEN RAISE; END IF;
 RETURN v_existing.result || jsonb_build_object('idempotent_replay',true);
WHEN OTHERS THEN
 -- Ne pas exposer le stock confidentiel par un message de rejet.
 IF SQLSTATE='P0002' AND SQLERRM ~* '(insufficient.*stock|have )' THEN
  RAISE EXCEPTION 'insufficient_stock' USING ERRCODE='P0002';
 END IF;
 RAISE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_b2b_order_v7(p_order_id uuid, p_reason text, p_manager_pin text, p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid            uuid := auth.uid();
  v_profile_id     uuid;
  v_role           text;
  v_order          record;
  v_balance_before numeric(14,2);
  v_balance_after  numeric(14,2);
  v_je_id          uuid;
  v_entry_no       text;
  v_ar_id          uuid;
  v_revenue_id     uuid;
  v_now            timestamptz := now();
  v_existing       jsonb;
  v_line           record;
  v_reason         text := btrim(COALESCE(p_reason, ''));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE='P0001'; END IF;
  SELECT id, role_code INTO v_profile_id, v_role FROM user_profiles WHERE auth_user_id=v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile_id IS NULL THEN RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE='P0001'; END IF;
  IF NOT has_permission(v_uid, 'b2b.order.cancel') THEN
    RAISE EXCEPTION 'permission_denied: b2b.order.cancel' USING ERRCODE='P0003';
  END IF;
  -- Motif exploitable : au moins 10 caractères dont une lettre.
  IF length(v_reason) < 10 OR v_reason !~ '[[:alpha:]]' THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE='P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE='P0001';
  END IF;
  -- Un PIN faux se RETOURNE : le compteur de verrouillage doit survivre à la réponse.
  IF NOT public._verify_pin_with_lockout(v_profile_id, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('b2b-cancel:'||p_idempotency_key::text,0));
    SELECT metadata INTO v_existing FROM audit_logs
     WHERE action='b2b.order.cancelled' AND metadata->>'idempotency_key'=p_idempotency_key::text LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'order_id', (v_existing->>'order_id')::uuid,
        'order_number', v_existing->>'order_number',
        'reversed_je_id', NULLIF(v_existing->>'reversed_je_id','')::uuid,
        'balance_after', (v_existing->>'balance_after')::numeric,
        'idempotent_replay', TRUE);
    END IF;
  END IF;

  -- Même ordre de verrous que paiement/retrait/édition.
  PERFORM id FROM public.customers WHERE id=(SELECT customer_id FROM public.orders WHERE id=p_order_id) FOR UPDATE;
  SELECT id, order_number, customer_id, total, status, order_type, financial_import_document_id,
         b2b_stock_consumed_at, b2b_delivered_at
    INTO v_order FROM orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order_not_found' USING ERRCODE='P0002'; END IF;
  IF v_order.order_type <> 'b2b' THEN RAISE EXCEPTION 'not_a_b2b_order' USING ERRCODE='P0001'; END IF;
  IF v_order.financial_import_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'financial_import_requires_dedicated_workflow' USING ERRCODE='P0003';
  END IF;
  IF v_order.status <> 'b2b_pending' THEN
    RAISE EXCEPTION 'order_not_cancellable (status: %)', v_order.status USING ERRCODE='P0001';
  END IF;
  -- ADR-055 règle 7 : une commande livrée ou retirée ne s'annule que par le SUPER_ADMIN.
  IF (v_order.b2b_delivered_at IS NOT NULL OR v_order.b2b_stock_consumed_at IS NOT NULL)
     AND v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'delivered_b2b_cancel_super_admin_only' USING ERRCODE='P0003';
  END IF;
  -- Un paiement se règle par son annulation, un ajustement n'en a pas : deux refus distincts.
  IF EXISTS (SELECT 1 FROM b2b_payment_allocations WHERE invoice_id = p_order_id AND payment_id IS NOT NULL) THEN
    RAISE EXCEPTION 'order_has_payments' USING ERRCODE='P0011';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_payment_allocations WHERE invoice_id = p_order_id AND adjustment_id IS NOT NULL) THEN
    RAISE EXCEPTION 'order_has_adjustments' USING ERRCODE='P0011';
  END IF;

  IF v_order.b2b_stock_consumed_at IS NOT NULL THEN
    FOR v_line IN SELECT * FROM public.b2b_order_stock_consumptions
      WHERE order_id=p_order_id ORDER BY product_id,unit LOOP
      PERFORM id FROM public.products WHERE id=v_line.product_id FOR UPDATE;
      PERFORM public._restore_sale_stock_v1(v_line.product_id,v_line.quantity,p_order_id,v_profile_id,
        'B2B order cancel — collected stock',p_unit:=v_line.unit);
    END LOOP;
  END IF;

  v_ar_id      := resolve_mapping_account('B2B_AR');
  v_revenue_id := resolve_mapping_account('SALE_B2B_REVENUE');
  PERFORM check_fiscal_period_open(v_now::date);
  v_entry_no   := next_journal_entry_number(v_now::date);
  INSERT INTO journal_entries (entry_number, entry_date, description, reference_type, reference_id, status, total_debit, total_credit, created_by)
    VALUES (v_entry_no, v_now::date, 'B2B order cancel '||v_order.order_number||' — '||left(v_reason,120),
            'b2b_order_cancel', p_order_id, 'posted', v_order.total, v_order.total, v_profile_id)
    RETURNING id INTO v_je_id;
  INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je_id, v_revenue_id, v_order.total, 0, 'Reverse B2B revenue — '||v_order.order_number),
    (v_je_id, v_ar_id,      0, v_order.total, 'Reverse B2B AR — '||v_order.order_number);

  SELECT b2b_current_balance INTO v_balance_before FROM customers WHERE id=v_order.customer_id FOR UPDATE;
  v_balance_before := COALESCE(v_balance_before,0);
  v_balance_after  := v_balance_before - v_order.total;
  IF v_balance_after < 0 THEN
    RAISE EXCEPTION 'balance_underflow_on_cancel (before: %, total: %)', v_balance_before, v_order.total USING ERRCODE='P0011';
  END IF;
  UPDATE customers SET b2b_current_balance=v_balance_after, updated_at=now() WHERE id=v_order.customer_id;

  UPDATE orders SET status='voided', voided_at=v_now, voided_by=v_profile_id,
                    void_reason=v_reason, updated_at=now()
   WHERE id=p_order_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_profile_id, 'b2b.order.cancelled', 'orders', p_order_id, jsonb_build_object(
    'order_id', p_order_id, 'order_number', v_order.order_number, 'customer_id', v_order.customer_id,
    'total', v_order.total, 'reason', v_reason, 'reversed_je_id', v_je_id,
    'balance_before', v_balance_before, 'balance_after', v_balance_after,
    'was_delivered', (v_order.b2b_delivered_at IS NOT NULL OR v_order.b2b_stock_consumed_at IS NOT NULL),
    'idempotency_key', p_idempotency_key, 'rpc_version', 'v7-pin'));

  RETURN jsonb_build_object('order_id', p_order_id, 'order_number', v_order.order_number,
    'reversed_je_id', v_je_id, 'balance_after', v_balance_after, 'idempotent_replay', FALSE);
END $function$;

REVOKE ALL ON FUNCTION public.create_b2b_order_v12(uuid, jsonb, text, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_b2b_order_v12(uuid, jsonb, text, date, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.edit_b2b_order_v5(uuid, jsonb, text, timestamp with time zone, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_b2b_order_v5(uuid, jsonb, text, timestamp with time zone, uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancel_b2b_order_v7(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_b2b_order_v7(uuid, text, text, uuid) TO authenticated, service_role;

-- 7. Retrait des versions remplacées ------------------------------------------
DROP FUNCTION public.create_b2b_order_v11(uuid, jsonb, text, date, uuid);
DROP FUNCTION public.edit_b2b_order_v4(uuid, jsonb, text, timestamp with time zone, uuid);
DROP FUNCTION public.cancel_b2b_order_v6(uuid, text, uuid);
DROP FUNCTION public.adjust_b2b_balance_v4(uuid, numeric, text, text, uuid, uuid, text);
DROP FUNCTION public.validate_b2b_credit_limit_v1(uuid, numeric);

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
