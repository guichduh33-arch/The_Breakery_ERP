-- ADR-060 — Contrôles quotidiens Q2 à Q8 (Q1 vitrine = lot 2). Lecture seule, SUPER_ADMIN seulement.
-- Reprend les requêtes de la tâche planifiée et leurs seuils réglés le 2026-12-08 sur 30 jours de
-- production. Changer un seuil = nouvelle migration. Libellés en anglais (interface).
-- Sortie : tableau jsonb {ctl, sev, kind, subject, detail, amount, key, explanation}.
-- sev : red = à examiner aujourd'hui ; orange = à surveiller ; info = action du propriétaire.

CREATE FUNCTION public.controls_daily_v1(p_day date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := public._controls_owner_v1();
  v_day date := coalesce(p_day, current_date - 1);
  v_from timestamptz := v_day::timestamptz;
  v_to timestamptz := (v_day + 1)::timestamptz;
  v jsonb;
BEGIN
  WITH names AS (SELECT id, full_name n, role_code = 'SUPER_ADMIN' AS owner FROM user_profiles),
  -- motifs courts admis (un seul mot) ; tout autre mot seul de 1 à 12 caractères est « vague »
  okr(w) AS (VALUES ('tips'),('tapped'),('expired'),('damaged'),('leftover'),('cosmetic'),('tasting'),('demo'),('other'),
                    ('staff'),('free'),('promo'),('rusak'),('basi'),('salah'),('dibuang'),('jatuh'),('gosong'),('expire'),
                    ('tester'),('sample'),('compliment')),
  a AS (SELECT al.*, coalesce(al.metadata->>'acting_cashier_id', al.actor_id::text) actor_txt,
               coalesce(al.metadata->>'reason', al.metadata->>'discount_reason', al.metadata->>'waste_reason') rsn
          FROM audit_logs al WHERE al.created_at >= v_from AND al.created_at < v_to),
  ---- Q7 : classement des lignes bancaires non rapprochées ----
  q7r AS (SELECT * FROM bank_reconciliations WHERE status <> 'finalized'),
  q7b AS (SELECT l.id, l.transaction_date d, l.amount, l.description, q7r.account_id
            FROM bank_statement_lines l JOIN q7r ON q7r.id = l.reconciliation_id
           WHERE NOT EXISTS (SELECT 1 FROM bank_reconciliation_bank_claims c WHERE c.bank_line_id = l.id)),
  q7g AS (SELECT l.id, l.account_id, j.entry_date d, l.debit - l.credit amt, j.entry_number,
            CASE WHEN j.reference_type = 'purchase_payment' THEN coalesce(pp.payment_group_id::text, po.supplier_id::text || j.entry_date)
                 WHEN j.reference_type IN ('expense','expense_payment') THEN coalesce(e.vendor_name, '?') || j.entry_date END grp,
            coalesce(s.name, e.vendor_name, j.description) who
          FROM journal_entry_lines l JOIN journal_entries j ON j.id = l.journal_entry_id
          LEFT JOIN purchase_payments pp ON j.reference_type = 'purchase_payment' AND pp.id = j.reference_id
          LEFT JOIN purchase_orders po ON po.id = pp.purchase_order_id LEFT JOIN suppliers s ON s.id = po.supplier_id
          LEFT JOIN expenses e ON j.reference_type IN ('expense','expense_payment') AND e.id = j.reference_id
          WHERE l.account_id IN (SELECT account_id FROM q7r)
            AND public._bank_gl_effective(j.status::text, j.reference_type, j.reference_id)
            AND NOT EXISTS (SELECT 1 FROM bank_reconciliation_gl_claims c WHERE c.gl_line_id = l.id)
            AND j.entry_date >= (SELECT min(period_start) - 10 FROM q7r)),
  q7one AS (SELECT b.id bid, g.who, g.entry_number, g.d gd, abs(b.d - g.d) gap,
              count(*) OVER (PARTITION BY b.id) nb, count(*) OVER (PARTITION BY g.id) ng
            FROM q7b b JOIN q7g g ON g.account_id = b.account_id
             AND abs(g.amt - b.amount) <= greatest(1000, 0.001 * abs(b.amount)) AND abs(b.d - g.d) <= 5),
  q7grp AS (SELECT grp, account_id, max(d) d, sum(amt) amt, count(*) n, min(who) who, string_agg(entry_number, ', ') jes
              FROM q7g WHERE grp IS NOT NULL GROUP BY grp, account_id HAVING count(*) >= 2),
  q7many AS (SELECT b.id bid, x.n, x.who, x.jes, count(*) OVER (PARTITION BY b.id) nb
               FROM q7b b JOIN q7grp x ON x.account_id = b.account_id
                AND abs(x.amt - b.amount) <= greatest(1000, 0.001 * abs(b.amount)) AND abs(b.d - x.d) <= 3),
  q7cls AS (SELECT b.*,
     CASE WHEN o.bid IS NOT NULL AND o.gap = 0 THEN 'exact'
          WHEN o.bid IS NOT NULL THEN 'date_shift'
          WHEN m.bid IS NOT NULL THEN 'grouped'
          WHEN EXISTS (SELECT 1 FROM q7one o2 WHERE o2.bid = b.id) THEN 'ambiguous'
          WHEN b.amount BETWEEN -15000 AND 0 THEN 'bank_fee'
          WHEN b.amount > 0 AND (b.description ~ 'DR 0000029511812' OR b.description ILIKE '%BREAKERY/LOT%') THEN 'card_settlement'
          WHEN b.description ~* '(cash ?bon|kasbon|credit usaha)' THEN 'staff_advance'
          ELSE 'unexplained' END cat,
     coalesce(o.who || ' (' || o.entry_number || CASE WHEN o.gap > 0 THEN ', booked ' || o.gd ELSE '' END || ')',
              m.who || ' (' || m.n || ' payments: ' || m.jes || ')') sugg
    FROM q7b b
    LEFT JOIN q7one o ON o.bid = b.id AND o.nb = 1 AND o.ng = 1
    LEFT JOIN q7many m ON m.bid = b.id AND m.nb = 1),
  f(ctl, sev, kind, subject, detail, amount, key) AS (
   ---------------- Q3 transactions de caisse ----------------
   SELECT 'Q3', CASE WHEN o.total >= 200000 THEN 'red' ELSE 'orange' END, 'void', coalesce(nv.n, '?'),
     'Order voided ' || o.order_number || ' — reason: ' || coalesce(o.void_reason, 'none'), o.total, 'Q3:void:' || o.id
   FROM orders o LEFT JOIN names nv ON nv.id = o.voided_by WHERE o.voided_at >= v_from AND o.voided_at < v_to
   UNION ALL
   SELECT 'Q3', CASE WHEN r.total >= 200000 OR r.authorized_by = r.refunded_by OR r.created_at - ro.paid_at < interval '30 minutes' THEN 'red' ELSE 'orange' END,
     'refund', coalesce(nr.n, '?'),
     'Refund ' || r.refund_number || ' — reason: ' || coalesce(r.reason, 'none')
       || CASE WHEN r.authorized_by = r.refunded_by THEN ' (self-authorized)' ELSE '' END
       || CASE WHEN r.created_at - ro.paid_at < interval '30 minutes'
               THEN ' — ' || round(extract(epoch FROM r.created_at - ro.paid_at) / 60) || ' min after payment' ELSE '' END,
     r.total, 'Q3:refund:' || r.id
   FROM refunds r LEFT JOIN names nr ON nr.id = r.refunded_by LEFT JOIN orders ro ON ro.id = r.order_id
   WHERE r.created_at >= v_from AND r.created_at < v_to
   UNION ALL
   SELECT 'Q3',
     CASE WHEN coalesce((a.metadata->>'order_discount_amount')::numeric, (a.metadata->>'discount_value')::numeric, 0) >= 50000 THEN 'red' ELSE 'orange' END,
     a.action, coalesce(n.n, '?'),
     CASE a.action WHEN 'order.discount_applied' THEN 'Discount' WHEN 'order.cancel_item' THEN 'Item cancelled'
       WHEN 'order.cancel_unpaid' THEN 'Unpaid order cancelled' WHEN 'order.item.update_qty' THEN 'Quantity reduced'
       WHEN 'order.payment_method_corrected' THEN 'Payment method corrected' WHEN 'order.price_overridden' THEN 'Price overridden'
       ELSE 'Combo price tolerated' END
       || ' ' || coalesce(a.metadata->>'order_number', '') || ' — reason: ' || coalesce(a.rsn, 'none')
       || ' — manager PIN: ' || coalesce(m.n, '-'),
     coalesce((a.metadata->>'order_discount_amount')::numeric, (a.metadata->>'discount_value')::numeric, (a.payload->>'amount')::numeric),
     'Q3:' || a.action || ':' || a.id
   FROM a LEFT JOIN names n ON n.id::text = a.actor_txt LEFT JOIN names m ON m.id::text = a.metadata->>'authorized_by'
   WHERE a.action IN ('order.discount_applied','order.cancel_item','order.cancel_unpaid','order.item.update_qty',
                      'order.payment_method_corrected','order.price_overridden','order.combo_price_tolerated')
   UNION ALL
   SELECT 'Q3', 'orange', 'reprints', coalesce(n.n, '?'), count(*) || ' receipt reprints', NULL::numeric,
     'Q3:reprints:' || coalesce(e.actor_id::text, '?')
   FROM pos_events e LEFT JOIN names n ON n.id = e.actor_id
   WHERE e.occurred_at >= v_from AND e.occurred_at < v_to AND e.event_type = 'receipt_reprinted'
   GROUP BY n.n, e.actor_id HAVING count(*) >= 15
   UNION ALL
   ---------------- Q4 clôture de caisse ----------------
   SELECT 'Q4', CASE WHEN abs(ps.variance_total) >= 50000 THEN 'red' ELSE 'orange' END, 'cash_variance', coalesce(n.n, '?'),
     'Cash variance ' || round(ps.variance_total) || ' — note: ' || coalesce(ps.closing_notes, 'none')
       || CASE WHEN ps.variance_approved_by IS NOT NULL THEN ' — approved by ' || coalesce(ap.n, '?') ELSE '' END,
     ps.variance_total, 'Q4:cash_variance:' || ps.id
   FROM pos_sessions ps LEFT JOIN names n ON n.id = ps.closed_by LEFT JOIN names ap ON ap.id = ps.variance_approved_by
   WHERE ps.closed_at >= v_from AND ps.closed_at < v_to AND abs(coalesce(ps.variance_total, 0)) >= 20000
   UNION ALL
   SELECT 'Q4', 'red', 'open_session', coalesce(n.n, '?'),
     'Register session open for ' || round(extract(epoch FROM now() - ps.opened_at) / 3600) || ' h, not closed', NULL, 'Q4:open_session:' || ps.id
   FROM pos_sessions ps LEFT JOIN names n ON n.id = ps.opened_by
   WHERE ps.closed_at IS NULL AND ps.opened_at < now() - interval '18 hours'
   UNION ALL
   SELECT 'Q4', 'red', 'close_undone', coalesce(n.n, '?'), 'Register close undone', NULL, 'Q4:close_undone:' || a.id
   FROM a LEFT JOIN names n ON n.id = a.actor_id WHERE a.action = 'shift.close_undone'
   UNION ALL
   SELECT 'Q4', 'orange', 'no_display_closing', '-', 'No display closing recorded for this day', NULL, 'Q4:no_display_closing'
   WHERE NOT EXISTS (SELECT 1 FROM display_day_closings c WHERE c.business_day = v_day)
     AND EXISTS (SELECT 1 FROM orders o WHERE o.paid_at >= v_from AND o.paid_at < v_to)
   UNION ALL
   ---------------- Q5 comportements ----------------
   SELECT 'Q5', CASE WHEN count(*) >= 5 THEN 'red' ELSE 'orange' END, 'auth_failures', coalesce(n.n, 'unknown'),
     count(*) || ' failed login/PIN attempts' || coalesce(' — IP: ' || string_agg(DISTINCT a.metadata->>'ip', ', '), ''), NULL,
     'Q5:auth_failures:' || coalesce(a.actor_id::text, 'unknown')
   FROM a LEFT JOIN names n ON n.id = a.actor_id WHERE a.action IN ('login.failed','pin.failed','manager_pin.failed')
   GROUP BY n.n, a.actor_id HAVING count(*) >= 3
   UNION ALL
   SELECT 'Q5', CASE WHEN n.owner OR a.actor_id IS NULL THEN 'info' ELSE 'red' END, a.action,
     coalesce(n.n, CASE WHEN a.actor_id IS NULL THEN 'system (migration)' END, '?'),
     'Sensitive change: ' || a.action || coalesce(' ' || left(a.metadata::text, 200), ''), NULL, 'Q5:' || a.action || ':' || a.id
   FROM a LEFT JOIN names n ON n.id = a.actor_id
   WHERE a.action IN ('pin.locked','role.permission_granted','role.permission_revoked','user.role_change','user.create','user.deactivate',
                      'pin.change_admin','expense_threshold.updated','user.permission_override_set','customer.update_credit_terms',
                      'customer.store_credit_granted','product.cost_corrected')
      OR (a.action = 'setting.update' AND coalesce(a.metadata->>'category', '') NOT IN ('customer_display','receipt','printing'))
   UNION ALL
   SELECT 'Q5', CASE WHEN n.owner THEN 'info' ELSE 'red' END, a.action, coalesce(n.n, '?'),
     CASE a.action WHEN 'expense.self_approved' THEN 'Expense approved by its own author' ELSE 'Supplier payment by the PO author' END
       || coalesce(' — ' || (a.metadata->>'amount'), ''),
     (a.metadata->>'amount')::numeric, 'Q5:' || a.action || ':' || a.id
   FROM a LEFT JOIN names n ON n.id = a.actor_id WHERE a.action IN ('expense.self_approved','po.payment.self_paid')
   UNION ALL
   SELECT 'Q5', CASE WHEN count(*) >= 5 THEN 'orange' ELSE 'info' END, 'manager_pin_use', coalesce(n.n, '?'),
     count(*) || ' manager PIN approvals for: ' || string_agg(DISTINCT coalesce(c.n, '?'), ', '), NULL,
     'Q5:manager_pin_use:' || (a.metadata->>'authorized_by')
   FROM a LEFT JOIN names n ON n.id::text = a.metadata->>'authorized_by' LEFT JOIN names c ON c.id::text = a.actor_txt
   WHERE a.metadata ? 'authorized_by' AND a.metadata->>'authorized_by' <> a.actor_txt
   GROUP BY n.n, a.metadata->>'authorized_by'
   UNION ALL
   -- action validée par son propre auteur (le caissier tape son propre PIN manager)
   SELECT 'Q5', CASE WHEN bool_and(n.owner) THEN 'info' ELSE 'red' END, 'self_validated', coalesce(n.n, '?'),
     count(*) || ' actions approved with their author''s own PIN: ' || string_agg(DISTINCT a.action, ', '), NULL,
     'Q5:self_validated:' || a.actor_txt
   FROM a LEFT JOIN names n ON n.id::text = a.actor_txt WHERE a.metadata->>'authorized_by' = a.actor_txt
   GROUP BY n.n, a.actor_txt
   UNION ALL
   SELECT 'Q5', 'orange', 'vague_reason', coalesce(n.n, '?'), 'Empty or meaningless reason on ' || a.action || ': "' || a.rsn || '"', NULL,
     'Q5:vague_reason:' || a.id
   FROM a LEFT JOIN names n ON n.id::text = a.actor_txt
   WHERE a.rsn ~ '^\S{1,12}$' AND lower(a.rsn) NOT IN (SELECT w FROM okr)
   UNION ALL
   -- dernière vente boutique vers 19:50 (relevé 30 j, 2026-12-08) ; B2B exclu : paiement saisi au BO à toute heure
   SELECT 'Q5', 'orange', 'off_hours', coalesce(n.n, '?'), 'Sales outside opening hours (before 06:00 or after 21:00): ' || count(*) || ' orders',
     sum(o.total), 'Q5:off_hours:' || coalesce(o.served_by::text, '?')
   FROM orders o LEFT JOIN names n ON n.id = o.served_by
   WHERE o.paid_at >= v_from AND o.paid_at < v_to AND o.paid_at::time NOT BETWEEN time '06:00' AND time '21:00'
     AND o.order_type::text <> 'b2b'
   GROUP BY n.n, o.served_by
   UNION ALL
   ---------------- Q2 pertes ----------------
   SELECT 'Q2', CASE WHEN sum(sd.quantity * pr.cost_price) >= 200000 THEN 'red' ELSE 'orange' END, 'waste', coalesce(n.n, '?'),
     'Waste declared: ' || string_agg(pr.name || ' x' || round(sd.quantity, 1) || ' (' || coalesce(sd.waste_reason::text, '?') || ')', ', '),
     round(sum(sd.quantity * pr.cost_price)), 'Q2:waste:' || coalesce(sd.declared_by::text, '?')
   FROM stock_declarations sd JOIN products pr ON pr.id = sd.product_id LEFT JOIN names n ON n.id = sd.declared_by
   WHERE sd.declared_at >= v_from AND sd.declared_at < v_to AND sd.operation IN ('waste','display_waste')
   GROUP BY n.n, sd.declared_by
   UNION ALL
   SELECT 'Q2', 'orange', 'waste_no_reason', coalesce(n.n, '?'), count(*) || ' waste declarations without a reason',
     round(sum(sd.quantity * pr.cost_price)), 'Q2:waste_no_reason:' || coalesce(sd.declared_by::text, '?')
   FROM stock_declarations sd JOIN products pr ON pr.id = sd.product_id LEFT JOIN names n ON n.id = sd.declared_by
   WHERE sd.declared_at >= v_from AND sd.declared_at < v_to AND sd.operation IN ('waste','display_waste') AND sd.waste_reason IS NULL
   GROUP BY n.n, sd.declared_by
   UNION ALL
   SELECT 'Q2', 'orange', 'waste_vague_reason', coalesce(n.n, '?'),
     'Last 7 days: ' || count(*) || ' waste declarations with a vague reason (' || string_agg(DISTINCT sd.waste_reason::text, ', ') || ')',
     round(sum(sd.quantity * pr.cost_price)), 'Q2:waste_vague_reason:' || coalesce(sd.declared_by::text, '?')
   FROM stock_declarations sd JOIN products pr ON pr.id = sd.product_id LEFT JOIN names n ON n.id = sd.declared_by
   WHERE sd.operation IN ('waste','display_waste') AND sd.declared_at >= (v_day - 6)::timestamptz AND sd.declared_at < v_to
     AND sd.waste_reason::text IN ('other','tasting','cosmetic')
   GROUP BY n.n, sd.declared_by HAVING count(*) >= 3
   UNION ALL
   SELECT 'Q2', CASE WHEN min(sd.declared_at) < now() - interval '7 days' THEN 'red' ELSE 'orange' END, 'pending_declarations', coalesce(n.n, '?'),
     count(*) || ' declarations awaiting approval (oldest ' || min(sd.declared_at)::date || ')', NULL,
     'Q2:pending_declarations:' || coalesce(sd.declared_by::text, '?')
   FROM stock_declarations sd LEFT JOIN names n ON n.id = sd.declared_by WHERE sd.status = 'pending'
   GROUP BY n.n, sd.declared_by
   UNION ALL
   SELECT 'Q2', 'orange', 'production_waste', pr.name,
     'Production waste ' || round(100 * r.quantity_waste / nullif(r.quantity_produced, 0)) || '% (' || r.quantity_waste || '/' || r.quantity_produced || ') '
       || coalesce(r.waste_reason::text, ''),
     round(r.quantity_waste * pr.cost_price), 'Q2:production_waste:' || r.id
   FROM production_records r JOIN products pr ON pr.id = r.product_id
   WHERE r.production_date >= v_from AND r.production_date < v_to AND r.reverted_at IS NULL AND r.quantity_waste > 0.2 * r.quantity_produced
   UNION ALL
   SELECT 'Q2', 'orange', 'production_reverted', coalesce(n.n, '?'),
     'Production reverted: ' || pr.name || ' x' || r.quantity_produced || ' — reason: ' || coalesce(r.reverted_reason, 'none'), NULL,
     'Q2:production_reverted:' || r.id
   FROM production_records r JOIN products pr ON pr.id = r.product_id LEFT JOIN names n ON n.id = r.reverted_by
   WHERE r.reverted_at >= v_from AND r.reverted_at < v_to
   UNION ALL
   ---------------- Q6 B2B ----------------
   SELECT 'Q6', 'red', 'late', coalesce(c.name, '?'),
     'B2B ' || o.order_number || ' due ' || o.pickup_date || ', not delivered (' || (v_day - o.pickup_date) || ' days late), status ' || o.status,
     o.total, 'Q6:late:' || o.id
   FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
   WHERE o.pickup_date IS NOT NULL AND o.pickup_date <= v_day AND o.b2b_delivered_at IS NULL
     AND o.status::text NOT IN ('voided','cancelled','draft')
   UNION ALL
   SELECT 'Q6', 'orange', 'delivered_off_date', coalesce(c.name, '?'),
     'B2B ' || o.order_number || ' delivered ' || o.b2b_delivered_at::date || ' but due ' || o.pickup_date, o.total, 'Q6:delivered_off_date:' || o.id
   FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
   WHERE o.b2b_delivered_at >= v_from AND o.b2b_delivered_at < v_to AND o.b2b_delivered_at::date <> o.pickup_date
   UNION ALL
   SELECT 'Q6', CASE WHEN o.b2b_delivered_at IS NOT NULL AND a.created_at > o.b2b_delivered_at THEN 'red' ELSE 'orange' END, a.action, coalesce(n.n, '?'),
     CASE a.action WHEN 'b2b.order.edited' THEN 'B2B order edited' WHEN 'b2b.order.pickup_updated' THEN 'B2B due date changed'
       ELSE 'B2B order cancelled' END || ' ' || coalesce(o.order_number, '')
       || coalesce(' — total change: ' || (a.metadata->>'total_delta'), '')
       || CASE WHEN o.b2b_delivered_at IS NOT NULL AND a.created_at > o.b2b_delivered_at THEN ' — AFTER delivery' ELSE '' END,
     (a.metadata->>'total_delta')::numeric, 'Q6:' || a.action || ':' || a.id
   FROM a LEFT JOIN orders o ON o.id = a.entity_id LEFT JOIN names n ON n.id = a.actor_id
   WHERE a.action IN ('b2b.order.edited','b2b.order.pickup_updated','b2b.order.cancelled')
   UNION ALL
   ---------------- Q7 banque ----------------
   SELECT 'Q7', CASE WHEN c.cat IN ('card_settlement','staff_advance','unexplained') AND min(c.d) < current_date - 7 THEN 'red' ELSE 'orange' END,
     'bank_' || c.cat, ac.name,
     CASE c.cat
       WHEN 'exact' THEN 'Suggested match (same day, same amount), to confirm'
       WHEN 'date_shift' THEN 'Suggested match: same amount, different date, to confirm'
       WHEN 'grouped' THEN 'Suggested match: one transfer = several payments to the same supplier, to confirm'
       WHEN 'ambiguous' THEN 'Several possible entries for the same line, choose one'
       WHEN 'bank_fee' THEN 'Bank fees not booked'
       WHEN 'card_settlement' THEN 'Card/QRIS settlements received, transfer from the clearing account not booked'
       WHEN 'staff_advance' THEN 'Staff advance or loan paid from the bank, not booked'
       ELSE 'Bank line with no matching entry' END
     || ': ' || count(*) || ' lines (oldest ' || min(c.d) || ') — e.g. '
     || array_to_string((array_agg(c.d || ' ' || round(c.amount)
          || coalesce(' → ' || c.sugg, ' "' || left(btrim(c.description, '"'), 40) || '"') ORDER BY abs(c.amount) DESC))[1:3], '; '),
     sum(c.amount), 'Q7:bank_' || c.cat || ':' || c.account_id
   FROM q7cls c LEFT JOIN accounts ac ON ac.id = c.account_id GROUP BY c.cat, ac.name, c.account_id
   UNION ALL
   SELECT 'Q7', 'orange', 'statement_stale', ac.name,
     'Last statement imported ' || max(i.created_at)::date || ' (data up to ' || max(i.last_date) || ')', NULL, 'Q7:statement_stale:' || i.account_id
   FROM bank_statement_imports i LEFT JOIN accounts ac ON ac.id = i.account_id
   GROUP BY ac.name, i.account_id HAVING max(i.last_date) < current_date - 3
   UNION ALL
   SELECT 'Q7', CASE WHEN bool_and(n.owner) THEN 'info' ELSE 'red' END, 'matches_removed', coalesce(n.n, '?'),
     count(*) || ' reconciliation matches undone — reasons: ' || string_agg(DISTINCT coalesce(bm.removal_reason, 'none'), ', '),
     sum(bm.amount), 'Q7:matches_removed:' || coalesce(bm.removed_by::text, '?')
   FROM bank_reconciliation_matches bm LEFT JOIN names n ON n.id = bm.removed_by
   WHERE bm.removed_at >= v_from AND bm.removed_at < v_to GROUP BY n.n, bm.removed_by
   UNION ALL
   ---------------- Q8 caisse et coffre ----------------
   SELECT 'Q8', CASE WHEN cm.amount >= 1000000 THEN 'red' ELSE 'orange' END, 'cash_movement', coalesce(n.n, '?'),
     'Register cash ' || cm.direction || ' ' || round(cm.amount) || ' — ' || coalesce(cm.reason_code, '') || ' ' || coalesce(cm.reason, ''),
     cm.amount, 'Q8:cash_movement:' || cm.id
   FROM cash_movements cm LEFT JOIN names n ON n.id = cm.created_by
   WHERE cm.created_at >= v_from AND cm.created_at < v_to AND cm.amount >= 200000
   UNION ALL
   -- mouvements entre coffre, petite caisse et cash à déposer : pas de second validateur dans l'app
   SELECT 'Q8', CASE WHEN n.owner THEN 'info' WHEN (a.metadata->>'amount')::numeric >= 5000000 THEN 'red' ELSE 'orange' END,
     'fund_transfer', coalesce(n.n, '?'),
     'Fund transfer ' || coalesce(a.metadata->>'movement_type', '?') || ' ' || coalesce(a.metadata->>'amount', '')
       || ' (dated ' || coalesce(a.metadata->>'date', '?') || ')'
       || CASE WHEN coalesce(a.metadata->>'remark', '') = '' THEN ' — no remark' ELSE ' — ' || (a.metadata->>'remark') END,
     (a.metadata->>'amount')::numeric, 'Q8:fund_transfer:' || a.id
   FROM a LEFT JOIN names n ON n.id = a.actor_id WHERE a.action = 'cash.wallet_movement'
   UNION ALL
   SELECT 'Q8', CASE WHEN bool_and(n.owner) THEN 'info' ELSE 'red' END, 'manual_entries', coalesce(n.n, '?'),
     count(*) FILTER (WHERE a.action = 'accounting.je.manual_created') || ' manual journal entries, '
       || count(*) FILTER (WHERE a.action = 'accounting.je.manual_reversed') || ' reversals',
     sum((a.metadata->>'total_debit')::numeric), 'Q8:manual_entries:' || coalesce(a.actor_id::text, '?')
   FROM a LEFT JOIN names n ON n.id = a.actor_id
   WHERE a.action IN ('accounting.je.manual_created','accounting.je.manual_reversed') GROUP BY n.n, a.actor_id
   UNION ALL
   -- solde négatif d'un compte d'espèces à la fin du jour contrôlé
   SELECT 'Q8', 'red', 'negative_cash', ac.code || ' ' || ac.name, 'Negative balance at end of day: ' || round(sum(l.debit - l.credit)),
     round(sum(l.debit - l.credit)), 'Q8:negative_cash:' || ac.code
   FROM accounts ac JOIN journal_entry_lines l ON l.account_id = ac.id JOIN journal_entries je ON je.id = l.journal_entry_id
   WHERE ac.code IN ('1110','11101','1111','1114','1117') AND je.status::text = 'posted' AND je.entry_date <= v_day
   GROUP BY ac.code, ac.name HAVING sum(l.debit - l.credit) < 0
  )
  SELECT jsonb_agg(jsonb_build_object('ctl', ctl,
           -- convention de Mamat : un motif qui commence par « TEST » est un test, classé info
           'sev', CASE WHEN detail ~* '(reason: |")test' THEN 'info' ELSE sev END,
           'kind', kind, 'subject', subject, 'detail', detail, 'amount', amount, 'key', key))
    INTO v FROM f;
  RETURN jsonb_build_object('day', v_day, 'findings', public._controls_attach_explanations_v1(v, v_day));
END $$;

REVOKE ALL ON FUNCTION public.controls_daily_v1(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.controls_daily_v1(date) TO authenticated;
COMMENT ON FUNCTION public.controls_daily_v1(date) IS
  'ADR-060 — contrôles quotidiens Q2-Q8 du jour donné (veille par défaut). Lecture seule, SUPER_ADMIN seulement.';
