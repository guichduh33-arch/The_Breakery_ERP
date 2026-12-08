-- ADR-061 — Éléments conformes, validables en un clic par le propriétaire. Lecture seule, SUPER_ADMIN.
-- La fonction ne valide rien : le BO appelle ensuite, élément par élément, les RPC de validation en
-- service (bank_reconciliation_match, approve_stock_declaration, approve_expense), qui gardent leurs
-- droits, leur PIN et leur audit. Seuils mesurés le 2026-12-08 sur la production V3.
-- Sortie : {bank: [...], waste: [...], expenses: [...]}.

CREATE FUNCTION public.controls_conforming_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_owner uuid := public._controls_owner_v1();
  v_bank jsonb; v_waste jsonb; v_exp jsonb;
BEGIN
  ---------------- Rapprochements : correspondance unique, montant exact ----------------
  WITH r AS (SELECT * FROM bank_reconciliations WHERE status = 'draft'),
  b AS (SELECT l.id, l.reconciliation_id, l.transaction_date d, l.amount, l.description, r.account_id
          FROM bank_statement_lines l JOIN r ON r.id = l.reconciliation_id
         WHERE NOT EXISTS (SELECT 1 FROM bank_reconciliation_bank_claims c WHERE c.bank_line_id = l.id)),
  g AS (SELECT l.id, l.account_id, j.entry_date d, l.debit - l.credit amt, j.entry_number,
          CASE WHEN j.reference_type = 'purchase_payment' THEN coalesce(pp.payment_group_id::text, po.supplier_id::text || j.entry_date) END grp,
          coalesce(s.name, e.vendor_name, j.description) who
        FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
        LEFT JOIN purchase_payments pp ON j.reference_type = 'purchase_payment' AND pp.id = j.reference_id
        LEFT JOIN purchase_orders po ON po.id = pp.purchase_order_id LEFT JOIN suppliers s ON s.id = po.supplier_id
        LEFT JOIN expenses e ON j.reference_type IN ('expense','expense_payment') AND e.id = j.reference_id
        WHERE l.account_id IN (SELECT account_id FROM r)
          AND public._bank_gl_effective(j.status::text, j.reference_type, j.reference_id)
          AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_gl_claims c WHERE c.gl_line_id = l.id)
          AND j.entry_date >= (SELECT min(period_start) - 10 FROM r)),
  one AS (SELECT b.id bid, g.id gid, g.who, g.entry_number, g.d gd, abs(b.d - g.d) gap,
            count(*) OVER (PARTITION BY b.id) nb, count(*) OVER (PARTITION BY g.id) ng
          FROM b JOIN g ON g.account_id = b.account_id AND g.amt = b.amount AND abs(b.d - g.d) <= 5),
  grp AS (SELECT grp, account_id, max(d) d, sum(amt) amt, count(*) n, min(who) who,
                 array_agg(id) ids, string_agg(entry_number, ', ') jes
            FROM g WHERE grp IS NOT NULL GROUP BY grp, account_id HAVING count(*) >= 2),
  many AS (SELECT b.id bid, x.ids, x.n, x.who, x.jes, count(*) OVER (PARTITION BY b.id) nb
             FROM b JOIN grp x ON x.account_id = b.account_id AND x.amt = b.amount AND abs(b.d - x.d) <= 3),
  sel AS (
    SELECT b.*, ARRAY[o.gid] gl_ids, o.who || ' (' || o.entry_number || ')' label,
           CASE WHEN o.gap = 0 THEN 'exact' ELSE 'date_shift' END rule
      FROM b JOIN one o ON o.bid = b.id AND o.nb = 1 AND o.ng = 1
    UNION ALL
    SELECT b.*, m.ids, m.who || ' (' || m.n || ' payments: ' || m.jes || ')', 'grouped'
      FROM b JOIN many m ON m.bid = b.id AND m.nb = 1
     WHERE NOT EXISTS (SELECT 1 FROM one o WHERE o.bid = b.id))
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'reconciliation_id', sel.reconciliation_id, 'bank_line_ids', jsonb_build_array(sel.id), 'gl_line_ids', to_jsonb(sel.gl_ids),
           'date', sel.d, 'amount', sel.amount, 'bank_text', left(btrim(sel.description, '"'), 80), 'label', sel.label, 'rule', sel.rule)
         ORDER BY sel.d, sel.amount), '[]'::jsonb)
    INTO v_bank
    FROM sel
   -- une écriture ne sert qu'une fois : écarte les groupes qui se recouvrent
   WHERE NOT EXISTS (SELECT 1 FROM sel s2 WHERE s2.id <> sel.id AND s2.gl_ids && sel.gl_ids);

  ---------------- Pertes en attente ----------------
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'declaration_id', sd.id, 'product', pr.name, 'quantity', sd.quantity, 'waste_reason', sd.waste_reason,
           'value', round(sd.quantity * pr.cost_price), 'declared_by', up.full_name, 'declared_at', sd.declared_at)
         ORDER BY sd.declared_at), '[]'::jsonb)
    INTO v_waste
    FROM stock_declarations sd JOIN products pr ON pr.id = sd.product_id LEFT JOIN user_profiles up ON up.id = sd.declared_by
   WHERE sd.status = 'pending' AND sd.operation IN ('waste','display_waste')
     AND sd.waste_reason IS NOT NULL
     AND sd.declared_by IS DISTINCT FROM v_owner
     AND sd.quantity > 0 AND sd.quantity <= coalesce(sd.baseline_quantity, sd.quantity)
     AND sd.quantity * pr.cost_price <= 100000
     AND NOT EXISTS (SELECT 1 FROM stock_declarations d2
                      WHERE d2.product_id = sd.product_id AND d2.id <> sd.id AND d2.status <> 'rejected'
                        AND d2.operation IN ('waste','display_waste') AND d2.declared_at::date = sd.declared_at::date);

  ---------------- Dépenses soumises ----------------
  WITH hist AS (
    SELECT e.id, count(h.id) n, percentile_cont(0.8) WITHIN GROUP (ORDER BY h.amount) p80
      FROM expenses e
      LEFT JOIN expenses h ON h.category_id = e.category_id AND h.deleted_at IS NULL AND h.status IN ('approved','paid')
       AND NOT coalesce(h.is_historical_import, false) AND h.created_at < e.created_at AND h.created_at >= e.created_at - interval '90 days'
     WHERE e.status = 'submitted' AND e.deleted_at IS NULL
     GROUP BY e.id)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'expense_id', e.id, 'expense_number', e.expense_number, 'category', c.name, 'vendor', e.vendor_name,
           'amount', e.amount, 'usual_max', round(h.p80), 'category_count_90d', h.n, 'created_by', up.full_name,
           'expense_date', e.expense_date)
         ORDER BY e.expense_date), '[]'::jsonb)
    INTO v_exp
    FROM expenses e JOIN hist h ON h.id = e.id
    LEFT JOIN expense_categories c ON c.id = e.category_id LEFT JOIN user_profiles up ON up.id = e.created_by
   WHERE h.n >= 5 AND e.amount <= h.p80 AND e.amount <= 5000000
     AND (e.receipt_url IS NOT NULL OR coalesce(e.invoice_exempt, false))
     AND e.created_by IS DISTINCT FROM v_owner
     -- circuit à plusieurs étapes : le propriétaire doit pouvoir valider l'étape suivante
     -- (approve_expense refuserait sinon par missing_role ou sod_already_approved)
     AND NOT EXISTS (SELECT 1 FROM expense_approvals a WHERE a.expense_id = e.id AND a.approver_user_id = v_owner)
     AND coalesce(e.required_approval_steps_snapshot -> coalesce(e.current_approval_step, 0) -> 'role_codes',
                  '["SUPER_ADMIN"]'::jsonb) ? 'SUPER_ADMIN';

  RETURN jsonb_build_object('bank', v_bank, 'waste', v_waste, 'expenses', v_exp);
END $$;

REVOKE ALL ON FUNCTION public.controls_conforming_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.controls_conforming_v1() TO authenticated;
COMMENT ON FUNCTION public.controls_conforming_v1() IS
  'ADR-061 — éléments conformes (rapprochements, pertes, dépenses) validables en un clic par le propriétaire. Lecture seule, SUPER_ADMIN.';
