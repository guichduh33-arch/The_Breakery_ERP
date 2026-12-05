-- Lot antifraude 4, domaine comptabilité et B2B (2026-12-05) — ADR-055 règles 7, 8
-- et 9, ADR-056 (exemption du propriétaire à la règle 8).
--
-- Règle 7 : l'annulation d'une commande B2B déjà livrée ou retirée est réservée
--   au SUPER_ADMIN (cancel_b2b_order).
-- Règle 8 : la personne qui paie un fournisseur n'est pas celle qui a créé le
--   bon de commande (record_po_payment, record_supplier_payment). ADR-056 : le
--   SUPER_ADMIN en est exempté ; l'exemption est tracée (`self_payment`).
-- Règle 9 : le verrouillage définitif d'une période et la clôture d'un exercice
--   sont réservés au SUPER_ADMIN (close_fiscal_period, close_fiscal_year).
--
-- Corps repris du live (pg_get_functiondef) ; seuls les ajouts commentés
-- « ADR-055 » changent. Les refus de rôle passent AVANT la vérification du PIN :
-- un refus ne consomme pas de tentative.

-- ---------------------------------------------------------------------------
-- Règle 7 — cancel_b2b_order_v6
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_b2b_order_v6(p_order_id uuid, p_reason text, p_idempotency_key uuid DEFAULT NULL::uuid)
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
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE='P0001'; END IF;
  SELECT id, role_code INTO v_profile_id, v_role FROM user_profiles WHERE auth_user_id=v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile_id IS NULL THEN RAISE EXCEPTION 'user_profile_not_found' USING ERRCODE='P0001'; END IF;
  IF NOT has_permission(v_uid, 'b2b.order.cancel') THEN
    RAISE EXCEPTION 'permission_denied: b2b.order.cancel' USING ERRCODE='P0003';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE='P0001';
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
  IF EXISTS (SELECT 1 FROM b2b_payment_allocations WHERE invoice_id = p_order_id) THEN
    RAISE EXCEPTION 'order_has_payments' USING ERRCODE='P0011';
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
    VALUES (v_entry_no, v_now::date, 'B2B order cancel '||v_order.order_number||' — '||left(p_reason,120),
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
                    void_reason=p_reason, updated_at=now()
   WHERE id=p_order_id;

  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_profile_id, 'b2b.order.cancelled', 'orders', p_order_id, jsonb_build_object(
    'order_id', p_order_id, 'order_number', v_order.order_number, 'customer_id', v_order.customer_id,
    'total', v_order.total, 'reason', p_reason, 'reversed_je_id', v_je_id,
    'balance_before', v_balance_before, 'balance_after', v_balance_after,
    'was_delivered', (v_order.b2b_delivered_at IS NOT NULL OR v_order.b2b_stock_consumed_at IS NOT NULL),
    'idempotency_key', p_idempotency_key, 'rpc_version', 'v6-delivered-super-admin'));

  RETURN jsonb_build_object('order_id', p_order_id, 'order_number', v_order.order_number,
    'reversed_je_id', v_je_id, 'balance_after', v_balance_after, 'idempotent_replay', FALSE);
END $function$;

-- ---------------------------------------------------------------------------
-- Règle 9 — close_fiscal_period_v4 (verrouillage) et close_fiscal_year_v4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_fiscal_period_v4(p_period_id uuid, p_manager_pin text, p_lock boolean DEFAULT false, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid     UUID := auth.uid();
  v_profile UUID;
  v_role    TEXT;
  v_period  RECORD;
  v_new_status TEXT;
  v_reason  TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
BEGIN
  IF p_period_id IS NULL THEN
    RAISE EXCEPTION 'period_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;
  IF COALESCE(p_lock, false) AND (v_reason IS NULL OR length(v_reason) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'reason_required' USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT id, role_code INTO v_profile, v_role FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  IF NOT public.has_permission(v_uid, 'accounting.period.close') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  -- ADR-055 règle 9 : le verrouillage définitif est réservé au SUPER_ADMIN.
  IF COALESCE(p_lock, false) AND v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'fiscal_lock_super_admin_only' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  SELECT * INTO v_period FROM fiscal_periods WHERE id = p_period_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'period_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_period.status = 'locked' THEN
    RAISE EXCEPTION 'period_already_locked' USING ERRCODE = 'P0003';
  END IF;
  IF v_period.status = 'closed' AND NOT p_lock THEN
    RAISE EXCEPTION 'period_already_closed' USING ERRCODE = 'P0003';
  END IF;

  v_new_status := CASE WHEN p_lock THEN 'locked' ELSE 'closed' END;

  IF p_lock THEN
    UPDATE fiscal_periods
      SET status = v_new_status,
          locked_by = v_profile,
          locked_at = now(),
          lock_reason = v_reason
      WHERE id = p_period_id;
  ELSE
    UPDATE fiscal_periods
      SET status = v_new_status,
          closed_by = v_profile,
          closed_at = now()
      WHERE id = p_period_id;
  END IF;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES (
    'accounting.period.closed',
    'fiscal_periods',
    p_period_id,
    jsonb_build_object(
      'period_start', v_period.period_start,
      'period_end',   v_period.period_end,
      'old_status',   v_period.status,
      'new_status',   v_new_status
    ) || CASE WHEN p_lock THEN jsonb_build_object('reason', v_reason) ELSE '{}'::jsonb END,
    v_profile
  );

  RETURN jsonb_build_object(
    'period_id',    p_period_id,
    'period_start', v_period.period_start,
    'period_end',   v_period.period_end,
    'new_status',   v_new_status,
    'closed_at',    now()
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.close_fiscal_year_v4(p_fiscal_year integer, p_manager_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid        UUID := auth.uid();
  v_profile    UUID;
  v_role       TEXT;
  v_start      DATE;
  v_end        DATE;
  v_cnt        INT;
  v_not_closed INT;
  v_re_id      UUID;
  v_line_cnt   INT;
  v_dr_total   NUMERIC(14,2);
  v_cr_total   NUMERIC(14,2);
  v_net        NUMERIC(14,2);
  v_je_id      UUID;
  v_entry_no   TEXT;
  v_seeded     INT := 0;
BEGIN
  IF p_fiscal_year IS NULL OR p_fiscal_year NOT BETWEEN 2020 AND 2100 THEN
    RAISE EXCEPTION 'fiscal_year_invalid' USING ERRCODE = 'P0001';
  END IF;
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  SELECT id, role_code INTO v_profile, v_role FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL LIMIT 1;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public.has_permission(v_uid, 'accounting.year.close') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  -- ADR-055 règle 9 : la clôture d'exercice (définitive) est réservée au SUPER_ADMIN.
  IF v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'fiscal_year_close_super_admin_only' USING ERRCODE = 'P0003';
  END IF;
  IF NOT public._verify_pin_with_lockout(v_profile, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin');
  END IF;

  v_start := make_date(p_fiscal_year, 1, 1);
  v_end   := make_date(p_fiscal_year, 12, 31);

  -- Préconditions : 12 périodes toutes closed/locked (FOR UPDATE sérialise)
  SELECT COUNT(*), COUNT(*) FILTER (WHERE status NOT IN ('closed','locked'))
    INTO v_cnt, v_not_closed
    FROM (SELECT status FROM fiscal_periods
            WHERE period_start >= v_start AND period_end <= v_end
            FOR UPDATE) p;
  IF v_cnt < 12 THEN
    RAISE EXCEPTION 'fiscal_year_periods_missing: % of 12 seeded for %', v_cnt, p_fiscal_year
      USING ERRCODE = 'P0002';
  END IF;
  IF v_not_closed > 0 THEN
    RAISE EXCEPTION 'fiscal_year_periods_open: % period(s) of % not closed/locked',
      v_not_closed, p_fiscal_year USING ERRCODE = 'P0003';
  END IF;

  IF EXISTS (SELECT 1 FROM journal_entries
              WHERE reference_type = 'year_close'
                AND entry_date = v_end
                AND status IN ('posted','locked')) THEN
    RAISE EXCEPTION 'year_already_closed: %', p_fiscal_year USING ERRCODE = 'P0003';
  END IF;

  SELECT id INTO v_re_id FROM accounts WHERE code = '3200' AND is_active;
  IF v_re_id IS NULL THEN
    RAISE EXCEPTION 'retained_earnings_account_missing: 3200' USING ERRCODE = 'P0002';
  END IF;

  -- Agrégat P&L de l'exercice (dédup canonique sale_void+refund)
  SELECT COUNT(*),
         COALESCE(SUM(CASE WHEN net_credit > 0 THEN net_credit END), 0),
         COALESCE(SUM(CASE WHEN net_credit < 0 THEN -net_credit END), 0),
         COALESCE(SUM(net_credit), 0)
    INTO v_line_cnt, v_dr_total, v_cr_total, v_net
    FROM (
      SELECT (SUM(COALESCE(jel.credit,0)) - SUM(COALESCE(jel.debit,0)))::NUMERIC(14,2) AS net_credit
        FROM accounts a
        JOIN journal_entry_lines jel ON jel.account_id = a.id
        JOIN journal_entries je      ON je.id = jel.journal_entry_id
       WHERE a.account_class IN (4,5,6)
         AND je.status IN ('posted','locked')
         AND je.entry_date BETWEEN v_start AND v_end
         AND je.reference_type IS DISTINCT FROM 'year_close'
         AND NOT (je.reference_type = 'sale_void'
                  AND EXISTS (SELECT 1 FROM journal_entries jr JOIN refunds rf ON rf.id = jr.reference_id WHERE jr.reference_type = 'sale_refund' AND rf.order_id = je.reference_id))
       GROUP BY a.id
      HAVING (SUM(COALESCE(jel.credit,0)) - SUM(COALESCE(jel.debit,0))) <> 0
    ) nets;

  IF v_line_cnt > 0 THEN
    v_entry_no := next_journal_entry_number(v_end);

    INSERT INTO journal_entries (
      entry_number, entry_date, description, reference_type, reference_id,
      status, total_debit, total_credit, created_by
    ) VALUES (
      v_entry_no, v_end,
      'Year-end close ' || p_fiscal_year || ' — P&L carry-forward to 3200 Retained Earnings',
      'year_close', NULL, 'posted',
      v_dr_total + CASE WHEN v_net < 0 THEN -v_net ELSE 0 END,
      v_cr_total + CASE WHEN v_net > 0 THEN  v_net ELSE 0 END,
      v_profile
    ) RETURNING id INTO v_je_id;

    -- Lignes de zérotage 4/5/6 (même agrégat que ci-dessus, JE de clôture exclue)
    INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
    SELECT v_je_id, nets.account_id,
           CASE WHEN nets.net_credit > 0 THEN nets.net_credit ELSE 0 END,
           CASE WHEN nets.net_credit < 0 THEN -nets.net_credit ELSE 0 END,
           'Year-end close ' || p_fiscal_year
      FROM (
        SELECT a.id AS account_id,
               (SUM(COALESCE(jel.credit,0)) - SUM(COALESCE(jel.debit,0)))::NUMERIC(14,2) AS net_credit
          FROM accounts a
          JOIN journal_entry_lines jel ON jel.account_id = a.id
          JOIN journal_entries je      ON je.id = jel.journal_entry_id
         WHERE a.account_class IN (4,5,6)
           AND je.status IN ('posted','locked')
           AND je.entry_date BETWEEN v_start AND v_end
           AND je.reference_type IS DISTINCT FROM 'year_close'
           AND je.id <> v_je_id
           AND NOT (je.reference_type = 'sale_void'
                    AND EXISTS (SELECT 1 FROM journal_entries jr JOIN refunds rf ON rf.id = jr.reference_id WHERE jr.reference_type = 'sale_refund' AND rf.order_id = je.reference_id))
         GROUP BY a.id
        HAVING (SUM(COALESCE(jel.credit,0)) - SUM(COALESCE(jel.debit,0))) <> 0
      ) nets;

    IF v_net <> 0 THEN
      INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit, credit, description)
      VALUES (v_je_id, v_re_id,
              CASE WHEN v_net < 0 THEN -v_net ELSE 0 END,
              CASE WHEN v_net > 0 THEN  v_net ELSE 0 END,
              'Net result ' || p_fiscal_year || ' → Retained Earnings');
    END IF;
  END IF;

  -- Seed N+1 (rend le fail-closed _077 sûr dans la durée)
  INSERT INTO fiscal_periods (period_start, period_end, status, notes)
  SELECT date_trunc('month', d)::DATE,
         (date_trunc('month', d) + INTERVAL '1 month' - INTERVAL '1 day')::DATE,
         'open',
         'Seeded by close_fiscal_year_v4(' || p_fiscal_year || ')'
    FROM generate_series(make_date(p_fiscal_year + 1, 1, 1),
                         make_date(p_fiscal_year + 1, 12, 1),
                         INTERVAL '1 month') AS d
  ON CONFLICT (period_end) DO NOTHING;
  GET DIAGNOSTICS v_seeded = ROW_COUNT;

  INSERT INTO audit_logs (action, entity_type, entity_id, metadata, actor_id)
  VALUES (
    'accounting.year.closed', 'journal_entries', v_je_id,
    jsonb_build_object(
      'fiscal_year',  p_fiscal_year,
      'net_result',   v_net,
      'line_count',   v_line_cnt,
      'entry_number', v_entry_no,
      'periods_seeded_next_year', v_seeded
    ),
    v_profile
  );

  RETURN jsonb_build_object(
    'fiscal_year',  p_fiscal_year,
    'je_id',        v_je_id,
    'entry_number', v_entry_no,
    'net_result',   v_net,
    'line_count',   v_line_cnt,
    'retained_earnings_account', '3200',
    'periods_seeded_next_year',  v_seeded
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- Règle 8 — record_po_payment_v4 et record_supplier_payment_v3
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_po_payment_v4(p_po_id uuid, p_amount numeric, p_method text, p_reference text DEFAULT NULL::text, p_idempotency_key uuid DEFAULT NULL::uuid, p_paid_at timestamp with time zone DEFAULT now())
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid       UUID := auth.uid();
  v_profile   UUID;
  v_role      TEXT;
  v_po_status TEXT;
  v_po_owner  UUID;
  v_result    JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, role_code INTO v_profile, v_role FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;

  IF NOT has_permission(v_uid, 'purchasing.po.pay') THEN
    RAISE EXCEPTION 'permission_denied: purchasing.po.pay' USING ERRCODE = 'P0003';
  END IF;

  IF p_po_id IS NULL THEN
    RAISE EXCEPTION 'po_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'P0001';
  END IF;
  IF p_method IS NULL OR length(trim(p_method)) = 0 THEN
    RAISE EXCEPTION 'method_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT status, created_by INTO v_po_status, v_po_owner FROM purchase_orders WHERE id = p_po_id FOR UPDATE;
  IF v_po_status = 'cancelled' THEN
    RAISE EXCEPTION 'po_cancelled: payment refused on a cancelled purchase order' USING ERRCODE = 'P0001';
  END IF;
  -- ADR-055 règle 8 + ADR-056 : le créateur du bon ne le paie pas, sauf SUPER_ADMIN.
  IF v_po_owner = v_profile AND v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'payer_is_po_creator' USING ERRCODE = 'P0003';
  END IF;

  v_result := _record_po_payment_internal_v2(
    p_po_id            := p_po_id,
    p_amount           := p_amount,
    p_method           := p_method,
    p_reference        := p_reference,
    p_idempotency_key  := p_idempotency_key,
    p_actor            := v_profile,
    p_paid_at          := COALESCE(p_paid_at, now()),
    p_payment_group_id := NULL
  );

  -- ADR-056 : l'exemption du propriétaire est tracée.
  IF v_po_owner = v_profile AND NOT COALESCE((v_result->>'idempotent_replay')::boolean, false) THEN
    INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_profile, 'po.payment.self_paid', 'purchase_order', p_po_id,
            jsonb_build_object('payment_id', v_result->>'payment_id', 'amount', p_amount,
                               'role', v_role, 'self_payment', true));
  END IF;

  RETURN v_result;
END $function$;

CREATE OR REPLACE FUNCTION public.record_supplier_payment_v3(p_supplier_id uuid, p_po_ids uuid[], p_amount numeric, p_method text, p_reference text DEFAULT NULL::text, p_paid_at timestamp with time zone DEFAULT now(), p_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid       uuid := auth.uid();
  v_profile   uuid;
  v_role      text;
  v_ids       uuid[];
  v_po        record;
  v_total_due numeric(14,2) := 0;
  v_left      numeric(14,2);
  v_part      numeric(14,2);
  v_res       jsonb;
  v_lines     jsonb := '[]'::jsonb;
  v_self_pos  uuid[] := '{}';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = 'P0001';
  END IF;
  SELECT id, role_code INTO v_profile, v_role FROM user_profiles
    WHERE auth_user_id = v_uid AND deleted_at IS NULL;
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = 'P0003';
  END IF;
  IF NOT has_permission(v_uid, 'purchasing.po.pay') THEN
    RAISE EXCEPTION 'permission_denied: purchasing.po.pay' USING ERRCODE = 'P0003';
  END IF;

  IF p_supplier_id IS NULL THEN
    RAISE EXCEPTION 'supplier_id_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive' USING ERRCODE = 'P0001';
  END IF;
  IF p_method IS NULL OR length(trim(p_method)) = 0 THEN
    RAISE EXCEPTION 'method_required' USING ERRCODE = 'P0001';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = 'P0001';
  END IF;

  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_po_ids) x WHERE x IS NOT NULL;
  IF v_ids IS NULL OR cardinality(v_ids) < 1 THEN
    RAISE EXCEPTION 'po_ids_required' USING ERRCODE = 'P0001';
  END IF;

  -- Verrous dans un ordre stable, puis contrôles de chaque bon.
  FOR v_po IN
    SELECT po.* FROM purchase_orders po
     WHERE po.id = ANY (v_ids)
     ORDER BY po.id
     FOR UPDATE
  LOOP
    IF v_po.supplier_id IS DISTINCT FROM p_supplier_id THEN
      RAISE EXCEPTION 'po_supplier_mismatch: %', v_po.po_number USING ERRCODE = 'P0001';
    END IF;
    IF v_po.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002';
    END IF;
    IF v_po.status = 'cancelled' THEN
      RAISE EXCEPTION 'po_cancelled: %', v_po.po_number USING ERRCODE = 'P0001';
    END IF;
    -- ADR-055 règle 8 + ADR-056 : le créateur du bon ne le paie pas, sauf SUPER_ADMIN.
    IF v_po.created_by = v_profile THEN
      IF v_role IS DISTINCT FROM 'SUPER_ADMIN' THEN
        RAISE EXCEPTION 'payer_is_po_creator: %', v_po.po_number USING ERRCODE = 'P0003';
      END IF;
      v_self_pos := v_self_pos || v_po.id;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM purchase_orders WHERE id = ANY (v_ids)) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'po_not_found' USING ERRCODE = 'P0002';
  END IF;

  -- Rejeu, décidé SOUS les verrous : un appel concurrent de même clé a pu
  -- aboutir pendant l'attente. On rend alors les lignes de la première saisie.
  IF EXISTS (SELECT 1 FROM purchase_payments WHERE payment_group_id = p_idempotency_key) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'po_id', pp.purchase_order_id, 'payment_id', pp.id, 'amount', pp.amount)
             ORDER BY pp.created_at, pp.id), '[]'::jsonb)
      INTO v_lines
      FROM purchase_payments pp
     WHERE pp.payment_group_id = p_idempotency_key AND pp.reversal_of_id IS NULL;
    RETURN jsonb_build_object(
      'payment_group_id', p_idempotency_key,
      'amount_paid', (SELECT SUM(amount) FROM purchase_payments
                       WHERE payment_group_id = p_idempotency_key AND reversal_of_id IS NULL),
      'lines', v_lines,
      'idempotent_replay', true);
  END IF;

  -- Reste dû de chaque bon : la somme du grand livre, contre-passations comprises.
  FOR v_po IN
    SELECT po.id, po.po_number, po.total_amount - COALESCE(
             (SELECT SUM(pp.amount) FROM purchase_payments pp WHERE pp.purchase_order_id = po.id), 0) AS due
      FROM purchase_orders po WHERE po.id = ANY (v_ids)
  LOOP
    IF v_po.due <= 0 THEN
      RAISE EXCEPTION 'po_nothing_due: %', v_po.po_number USING ERRCODE = 'P0001';
    END IF;
    v_total_due := v_total_due + v_po.due;
  END LOOP;

  IF p_amount > v_total_due THEN
    RAISE EXCEPTION 'overpayment_not_allowed: remaining=% requested=%', v_total_due, p_amount
      USING ERRCODE = 'P0001';
  END IF;

  -- Répartition du plus ancien bon au plus récent.
  v_left := p_amount;
  FOR v_po IN
    SELECT po.id, po.total_amount - COALESCE(
             (SELECT SUM(pp.amount) FROM purchase_payments pp WHERE pp.purchase_order_id = po.id), 0) AS due
      FROM purchase_orders po WHERE po.id = ANY (v_ids)
     ORDER BY po.order_date NULLS LAST, po.created_at, po.id
  LOOP
    EXIT WHEN v_left <= 0;
    v_part := LEAST(v_left, v_po.due);
    v_res := _record_po_payment_internal_v2(
      p_po_id            := v_po.id,
      p_amount           := v_part,
      p_method           := p_method,
      p_reference        := p_reference,
      p_idempotency_key  := md5(p_idempotency_key::text || ':' || v_po.id::text)::uuid,
      p_actor            := v_profile,
      p_paid_at          := COALESCE(p_paid_at, now()),
      p_payment_group_id := p_idempotency_key);
    v_lines := v_lines || jsonb_build_object(
      'po_id', v_po.id, 'payment_id', v_res->>'payment_id', 'amount', v_part,
      'remaining_due', v_res->'remaining_due', 'derived_status', v_res->'derived_status');
    -- ADR-056 : l'exemption du propriétaire est tracée.
    IF v_po.id = ANY (v_self_pos) THEN
      INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
      VALUES (v_profile, 'po.payment.self_paid', 'purchase_order', v_po.id,
              jsonb_build_object('payment_id', v_res->>'payment_id', 'amount', v_part,
                                 'payment_group_id', p_idempotency_key,
                                 'role', v_role, 'self_payment', true));
    END IF;
    v_left := v_left - v_part;
  END LOOP;

  RETURN jsonb_build_object(
    'payment_group_id', p_idempotency_key,
    'amount_paid', p_amount,
    'lines', v_lines,
    'idempotent_replay', false);
END $function$;

-- ---------------------------------------------------------------------------
-- Commentaires, droits, retrait des anciennes versions
-- ---------------------------------------------------------------------------
COMMENT ON FUNCTION public.cancel_b2b_order_v6(uuid, text, uuid) IS
  'Annule une commande B2B en attente. ADR-055 règle 7 (2026-12-05) : livrée ou retirée, réservée au SUPER_ADMIN.';
COMMENT ON FUNCTION public.close_fiscal_period_v4(uuid, text, boolean, text) IS
  'Clôt ou verrouille une période. ADR-055 règle 9 (2026-12-05) : le verrouillage est réservé au SUPER_ADMIN.';
COMMENT ON FUNCTION public.close_fiscal_year_v4(integer, text) IS
  'Clôture un exercice. ADR-055 règle 9 (2026-12-05) : réservée au SUPER_ADMIN.';
COMMENT ON FUNCTION public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz) IS
  'Paie un bon de commande. ADR-055 règle 8 / ADR-056 : le créateur du bon ne le paie pas, sauf SUPER_ADMIN (tracé po.payment.self_paid).';
COMMENT ON FUNCTION public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid) IS
  'Paie plusieurs bons d''un fournisseur. ADR-055 règle 8 / ADR-056 : le créateur d''un bon ne le paie pas, sauf SUPER_ADMIN (tracé po.payment.self_paid).';

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_b2b_order_v6(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_fiscal_period_v4(uuid, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_fiscal_year_v4(integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_b2b_order_v6(uuid, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.close_fiscal_period_v4(uuid, text, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.close_fiscal_year_v4(integer, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_po_payment_v4(uuid, numeric, text, text, uuid, timestamptz) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_supplier_payment_v3(uuid, uuid[], numeric, text, text, timestamptz, uuid) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.cancel_b2b_order_v5(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.close_fiscal_period_v3(uuid, text, boolean, text);
DROP FUNCTION IF EXISTS public.close_fiscal_year_v3(integer, text);
DROP FUNCTION IF EXISTS public.record_po_payment_v3(uuid, numeric, text, text, uuid, timestamptz);
DROP FUNCTION IF EXISTS public.record_supplier_payment_v2(uuid, uuid[], numeric, text, text, timestamptz, uuid);
