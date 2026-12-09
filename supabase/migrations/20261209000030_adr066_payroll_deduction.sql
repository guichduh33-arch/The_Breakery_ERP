-- ADR-066 — Règlement d'une vente différée par retenue sur salaire.
--
-- Une commande différée (outstanding) d'un membre du personnel est déjà en
-- comptabilité depuis la vente : DR 1131 créance / CR 4100 ventes et 2110 PB1.
-- Le jour de la paie, la retenue éteint la créance contre la charge de salaire :
-- DR 6111 (mapping PAYROLL_DEDUCTION_EXPENSE) / CR 1131 (mapping POS_RECEIVABLE).
-- La paie elle-même reste une dépense du net versé (DR 6111 / CR banque) ; la
-- charge de salaire totale = net versé + retenue.
--
-- Aucun argent n'entre : aucune ligne order_payments, donc ni caisse, ni shift,
-- ni ventilation par moyen de paiement ne changent. La commande passe en paid.
-- Le remboursement d'une telle commande reste refusé par la famille
-- refund_order_rpc (règle « outstanding_must_be_fully_settled » : la somme des
-- paiements reste inférieure au total) — voulu : la retenue ne se rend pas en
-- espèces.
--
-- Contrôles : permission accounting.je.create_manual, PIN de l'appelant avec
-- verrouillage, second profil au-dessus de 1 000 000 IDR (même seuil et même
-- mécanique que l'ADR-055 règle 6), période fiscale ouverte, idempotence par
-- clé, trace audit_logs.

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

INSERT INTO public.accounting_mappings (mapping_key, account_code, description, is_active)
VALUES ('PAYROLL_DEDUCTION_EXPENSE', '6111',
        'Salary expense debited when staff unpaid orders are deducted from pay (ADR-066)', true)
ON CONFLICT (mapping_key) DO NOTHING;

ALTER TABLE public.journal_entries DROP CONSTRAINT journal_entries_reference_type_check;
ALTER TABLE public.journal_entries ADD CONSTRAINT journal_entries_reference_type_check CHECK (
  reference_type IS NULL OR reference_type = ANY (ARRAY[
    'sale', 'sale_void', 'sale_refund', 'purchase', 'purchase_return', 'purchase_payment',
    'expense', 'expense_payment', 'shift_close', 'adjustment', 'waste', 'opname', 'production',
    'transfer', 'manual', 'pos_outstanding', 'pos_outstanding_payment', 'stock_movement', 'void',
    'refund', 'cash_movement', 'b2b_order', 'b2b_payment', 'b2b_adjustment', 'b2b_order_cancel',
    'year_close', 'store_credit_grant', 'store_credit_conversion', 'store_credit_expiry',
    'customer_advance_receipt', 'customer_advance_application', 'fixed_asset_depreciation',
    'fixed_asset_disposal', 'payroll_deduction'
  ]::text[])
);

CREATE TABLE public.payroll_deductions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      uuid NOT NULL REFERENCES public.customers(id),
  employee_id      uuid NOT NULL REFERENCES public.user_profiles(id),
  entry_date       date NOT NULL,
  total            numeric(14,2) NOT NULL CHECK (total > 0),
  note             text NOT NULL CHECK (length(btrim(note)) BETWEEN 3 AND 500),
  journal_entry_id uuid NOT NULL UNIQUE REFERENCES public.journal_entries(id),
  created_by       uuid NOT NULL REFERENCES public.user_profiles(id),
  approved_by      uuid REFERENCES public.user_profiles(id),
  idempotency_key  uuid NOT NULL UNIQUE,
  request          jsonb NOT NULL,
  result           jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payroll_deductions_customer_idx ON public.payroll_deductions (customer_id, created_at DESC);
CREATE INDEX payroll_deductions_employee_idx ON public.payroll_deductions (employee_id, entry_date);

CREATE TABLE public.payroll_deduction_orders (
  deduction_id uuid NOT NULL REFERENCES public.payroll_deductions(id),
  order_id     uuid NOT NULL UNIQUE REFERENCES public.orders(id),
  amount       numeric(14,2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (deduction_id, order_id)
);

COMMENT ON TABLE public.payroll_deductions IS
  'ADR-066 : retenue sur salaire qui règle des ventes différées. Écrite par settle_outstanding_by_payroll uniquement.';
COMMENT ON TABLE public.payroll_deduction_orders IS
  'ADR-066 : commandes réglées par une retenue sur salaire ; une commande au plus une fois.';

ALTER TABLE public.payroll_deductions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_deduction_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payroll_deductions, public.payroll_deduction_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payroll_deductions, public.payroll_deduction_orders TO authenticated;
-- Lecture seule (tiroir d'écriture, historique) ; aucune écriture directe.
CREATE POLICY payroll_deductions_read ON public.payroll_deductions FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'accounting.gl.read')
      OR public.has_permission(auth.uid(), 'accounting.je.create_manual'));
CREATE POLICY payroll_deduction_orders_read ON public.payroll_deduction_orders FOR SELECT TO authenticated
  USING (public.has_permission(auth.uid(), 'accounting.gl.read')
      OR public.has_permission(auth.uid(), 'accounting.je.create_manual'));

CREATE FUNCTION public.settle_outstanding_by_payroll_v1(
  p_customer_id uuid, p_employee_id uuid, p_order_ids uuid[], p_entry_date date, p_note text,
  p_manager_pin text, p_idempotency_key uuid,
  p_approver_id uuid DEFAULT NULL, p_approver_pin text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid(); v_actor uuid; v_request jsonb; v_saved public.payroll_deductions;
  v_total numeric(14,2) := 0; v_count integer := 0; v_order record; v_due numeric(14,2);
  v_latest date; v_je uuid; v_id uuid := gen_random_uuid(); v_entry_no text;
  v_customer text; v_employee text; v_numbers text[] := '{}'; v_amounts jsonb := '[]';
  v_approver uuid; v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_permission(v_uid, 'accounting.je.create_manual') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = 'P0003'; END IF;
  SELECT id INTO v_actor FROM public.user_profiles
   WHERE auth_user_id = v_uid AND deleted_at IS NULL AND is_active;
  IF v_actor IS NULL THEN RAISE EXCEPTION 'permission_denied' USING ERRCODE = 'P0003'; END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key_required' USING ERRCODE = '22023'; END IF;

  v_request := jsonb_build_object('customer', p_customer_id, 'employee', p_employee_id,
    'orders', (SELECT jsonb_agg(x ORDER BY x) FROM unnest(p_order_ids) x),
    'entry_date', p_entry_date, 'note', btrim(p_note), 'approver', p_approver_id);
  PERFORM pg_advisory_xact_lock(hashtextextended('payroll-deduction:' || p_idempotency_key::text, 0));
  SELECT * INTO v_saved FROM public.payroll_deductions WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_saved.created_by <> v_actor OR v_saved.request <> v_request THEN
      RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = '22023'; END IF;
    RETURN v_saved.result || jsonb_build_object('idempotent_replay', true);
  END IF;

  IF p_customer_id IS NULL OR p_employee_id IS NULL OR p_entry_date IS NULL OR p_order_ids IS NULL
     OR cardinality(p_order_ids) NOT BETWEEN 1 AND 200
     OR array_position(p_order_ids, NULL) IS NOT NULL
     OR cardinality(p_order_ids) <> (SELECT count(DISTINCT x) FROM unnest(p_order_ids) x)
     OR coalesce(length(btrim(p_note)), 0) NOT BETWEEN 3 AND 500
     OR p_entry_date > current_date THEN
    RAISE EXCEPTION 'invalid_payroll_deduction' USING ERRCODE = '22023'; END IF;
  SELECT full_name INTO v_employee FROM public.user_profiles
   WHERE id = p_employee_id AND deleted_at IS NULL AND is_active;
  IF v_employee IS NULL THEN RAISE EXCEPTION 'employee_not_found' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(nullif(btrim(b2b_company_name), ''), name) INTO v_customer FROM public.customers
   WHERE id = p_customer_id AND deleted_at IS NULL;
  IF v_customer IS NULL THEN RAISE EXCEPTION 'customer_not_found' USING ERRCODE = '22023'; END IF;

  -- PIN de l'appelant : un refus est RENDU (pas levé) pour que le compteur de
  -- verrouillage soit commité, comme la famille create_manual_je.
  IF p_manager_pin IS NULL OR length(p_manager_pin) < 4 THEN
    RAISE EXCEPTION 'pin_required' USING ERRCODE = 'P0001'; END IF;
  IF NOT public._verify_pin_with_lockout(v_actor, p_manager_pin) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_pin'); END IF;

  FOR v_order IN
    SELECT o.id, o.order_number, o.total, o.status, o.outstanding_at, o.customer_id, o.order_type
      FROM public.orders o WHERE o.id = ANY(p_order_ids) ORDER BY o.id FOR UPDATE
  LOOP
    IF v_order.customer_id IS DISTINCT FROM p_customer_id OR v_order.outstanding_at IS NULL
       OR v_order.status NOT IN ('draft', 'pending_payment') OR v_order.order_type = 'b2b' THEN
      RAISE EXCEPTION 'outstanding_order_changed' USING ERRCODE = '23514'; END IF;
    SELECT v_order.total - coalesce(sum(p.amount), 0) INTO v_due
      FROM public.order_payments p WHERE p.order_id = v_order.id;
    IF v_due <= 0 THEN RAISE EXCEPTION 'outstanding_order_changed' USING ERRCODE = '23514'; END IF;
    v_count := v_count + 1;
    v_total := v_total + v_due;
    v_latest := greatest(v_latest, v_order.outstanding_at::date);
    v_numbers := v_numbers || v_order.order_number;
    v_amounts := v_amounts || jsonb_build_object('order_id', v_order.id, 'amount', v_due);
  END LOOP;
  IF v_count <> cardinality(p_order_ids) THEN
    RAISE EXCEPTION 'outstanding_order_changed' USING ERRCODE = '23514'; END IF;
  IF p_entry_date < v_latest THEN
    RAISE EXCEPTION 'entry_date_before_sale' USING ERRCODE = '22023'; END IF;
  PERFORM public.check_fiscal_period_open(p_entry_date);

  -- Même seuil et même mécanique que l'ADR-055 règle 6.
  IF v_total > 1000000 THEN
    IF NOT public._verify_second_approver_v1(v_actor, p_approver_id, p_approver_pin,
                                             'accounting.je.create_manual') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_approver_pin'); END IF;
    v_approver := p_approver_id;
  END IF;

  v_entry_no := public.next_journal_entry_number(p_entry_date);
  INSERT INTO public.journal_entries (entry_number, entry_date, description, reference_type,
    reference_id, status, total_debit, total_credit, created_by)
  VALUES (v_entry_no, p_entry_date,
    'Payroll deduction ' || v_employee || ' - ' || v_customer || ' (' || v_count || ' orders)',
    'payroll_deduction', v_id, 'posted', v_total, v_total, v_actor)
  RETURNING id INTO v_je;
  INSERT INTO public.journal_entry_lines (journal_entry_id, account_id, debit, credit, description) VALUES
    (v_je, public.resolve_mapping_account('PAYROLL_DEDUCTION_EXPENSE'), v_total, 0,
     'Staff purchases deducted from pay: ' || v_employee),
    (v_je, public.resolve_mapping_account('POS_RECEIVABLE'), 0, v_total,
     'Customer receivable settled by payroll deduction');

  v_result := jsonb_build_object('ok', true, 'deduction_id', v_id, 'journal_entry_id', v_je,
    'entry_number', v_entry_no, 'entry_date', p_entry_date, 'total', v_total,
    'orders_count', v_count, 'order_numbers', to_jsonb(v_numbers));

  INSERT INTO public.payroll_deductions (id, customer_id, employee_id, entry_date, total, note,
    journal_entry_id, created_by, approved_by, idempotency_key, request, result)
  VALUES (v_id, p_customer_id, p_employee_id, p_entry_date, v_total, btrim(p_note),
    v_je, v_actor, v_approver, p_idempotency_key, v_request, v_result);
  INSERT INTO public.payroll_deduction_orders (deduction_id, order_id, amount)
  SELECT v_id, (a->>'order_id')::uuid, (a->>'amount')::numeric FROM jsonb_array_elements(v_amounts) a;

  PERFORM set_config('breakery.outstanding_settlement', 'true', true);
  UPDATE public.orders SET status = 'paid', paid_at = now(), updated_at = now()
   WHERE id = ANY(p_order_ids);
  PERFORM set_config('breakery.outstanding_settlement', '', true);

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (v_actor, 'order.payroll_deduction', 'payroll_deductions', v_id,
    v_result || jsonb_build_object('customer_id', p_customer_id, 'employee_id', p_employee_id,
      'note', btrim(p_note), 'second_approver_id', v_approver, 'idempotency_key', p_idempotency_key));
  IF v_approver IS NOT NULL THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
    VALUES (v_approver, 'order.payroll_deduction.second_approved', 'payroll_deductions', v_id,
      jsonb_build_object('requested_by', v_actor, 'total', v_total, 'threshold', 1000000));
  END IF;
  RETURN v_result;
END $function$;

CREATE FUNCTION public.get_payroll_deduction_context_v1(p_customer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_permission(auth.uid(), 'accounting.je.create_manual') THEN
    RAISE EXCEPTION 'permission_denied' USING ERRCODE = 'P0003'; END IF;
  RETURN jsonb_build_object(
    'open_orders', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number,
          'outstanding_at', o.outstanding_at, 'status', o.status, 'total', o.total,
          'paid', coalesce(p.paid, 0), 'due', o.total - coalesce(p.paid, 0))
        ORDER BY o.outstanding_at, o.id)
        FROM public.orders o
        LEFT JOIN LATERAL (SELECT sum(amount) paid FROM public.order_payments WHERE order_id = o.id) p ON true
       WHERE o.customer_id = p_customer_id AND o.outstanding_at IS NOT NULL
         AND o.status IN ('draft', 'pending_payment') AND o.order_type <> 'b2b'
         AND o.total - coalesce(p.paid, 0) > 0), '[]'::jsonb),
    'employees', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name,
          'employee_code', u.employee_code) ORDER BY u.full_name, u.id)
        FROM public.user_profiles u WHERE u.deleted_at IS NULL AND u.is_active), '[]'::jsonb),
    'deductions', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'created_at' DESC) FROM (
        SELECT jsonb_build_object('id', d.id, 'entry_date', d.entry_date, 'total', d.total,
            'note', d.note, 'created_at', d.created_at, 'employee_name', e.full_name,
            'created_by_name', c.full_name, 'journal_entry_id', d.journal_entry_id,
            'entry_number', j.entry_number,
            'order_numbers', (SELECT jsonb_agg(o.order_number ORDER BY o.order_number)
               FROM public.payroll_deduction_orders po JOIN public.orders o ON o.id = po.order_id
              WHERE po.deduction_id = d.id)) x
          FROM public.payroll_deductions d
          JOIN public.user_profiles e ON e.id = d.employee_id
          JOIN public.user_profiles c ON c.id = d.created_by
          JOIN public.journal_entries j ON j.id = d.journal_entry_id
         WHERE d.customer_id = p_customer_id
         ORDER BY d.created_at DESC LIMIT 50) s), '[]'::jsonb));
END $function$;

REVOKE ALL ON FUNCTION public.settle_outstanding_by_payroll_v1(uuid,uuid,uuid[],date,text,text,uuid,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_payroll_deduction_context_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_outstanding_by_payroll_v1(uuid,uuid,uuid[],date,text,text,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_payroll_deduction_context_v1(uuid) TO authenticated;
