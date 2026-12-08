-- ADR-060 — Contrôles hebdomadaires H1 à H6, sur les 7 jours qui finissent la veille de p_end.
-- Lecture seule, SUPER_ADMIN seulement. Seuils réglés le 2026-12-08 sur la production.
-- Sortie : {period_start, period_end, findings[]} ; même forme d'alerte que controls_daily_v1.

CREATE FUNCTION public.controls_weekly_v1(p_end date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor uuid := public._controls_owner_v1();
  v_d1 date := coalesce(p_end, current_date);
  v_d0 date := v_d1 - 7;
  v jsonb;
BEGIN
  WITH names AS (SELECT id, full_name n, role_code = 'SUPER_ADMIN' AS owner FROM user_profiles),
  lines AS (
    SELECT poi.product_id, po.po_number, po.order_date, po.supplier_id,
           poi.unit_cost / nullif(poi.unit_factor_to_base, 0) base_cost, poi.quantity
      FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.po_id
     WHERE po.deleted_at IS NULL AND po.status <> 'cancelled' AND NOT coalesce(po.is_historical_import, false)),
  recent AS (SELECT * FROM lines WHERE order_date >= v_d0 AND order_date < v_d1),
  prev AS (SELECT DISTINCT ON (r.product_id, r.po_number) r.product_id, r.po_number, l.base_cost prev_cost,
                  l.order_date prev_date, l.supplier_id prev_sup
             FROM recent r JOIN lines l ON l.product_id = r.product_id AND l.order_date < r.order_date
            ORDER BY r.product_id, r.po_number, l.order_date DESC),
  -- opname_out compté : beaucoup de consommables ne sortent qu'à l'inventaire (relevé du 2026-12-08)
  conso AS (SELECT sm.product_id, sum(-sm.quantity) / 28.0 per_day FROM stock_movements sm
             WHERE sm.created_at > v_d1 - 28 AND sm.created_at < v_d1 AND sm.quantity < 0
               AND sm.movement_type::text IN ('sale','production_out','waste','production','opname_out')
             GROUP BY 1),
  f(ctl, sev, kind, subject, detail, amount, key) AS (
   ---------------- H2 prix d'achat ----------------
   SELECT 'H2', CASE WHEN r.base_cost > 1.25 * p.prev_cost THEN 'red' ELSE 'orange' END, 'price_increase', s.name,
     pr.name || ' on ' || r.po_number || ': ' || round(r.base_cost, 2) || ' vs ' || round(p.prev_cost, 2) || ' on ' || p.prev_date
       || ' (+' || round(100 * (r.base_cost / p.prev_cost - 1)) || '%)'
       || CASE WHEN r.supplier_id <> p.prev_sup THEN ' — different supplier' ELSE '' END
       || CASE WHEN r.base_cost > 3 * p.prev_cost THEN ' — probable unit error' ELSE '' END,
     round((r.base_cost - p.prev_cost) * r.quantity), 'H2:price_increase:' || r.po_number || ':' || r.product_id
   FROM recent r JOIN prev p ON p.product_id = r.product_id AND p.po_number = r.po_number
   JOIN products pr ON pr.id = r.product_id LEFT JOIN suppliers s ON s.id = r.supplier_id
   WHERE r.base_cost > 1.10 * p.prev_cost
   UNION ALL
   ---------------- H1 commandes vs besoin ----------------
   SELECT 'H1', 'orange', 'ordered_with_stock', pr.name,
     'Ordered on ' || string_agg(DISTINCT r.po_number, ', ') || ' while stock covers ' || round(max(pr.current_stock / c.per_day)) || ' days of use',
     NULL, 'H1:ordered_with_stock:' || r.product_id
   FROM recent r JOIN products pr ON pr.id = r.product_id JOIN conso c ON c.product_id = r.product_id AND c.per_day > 0
   WHERE pr.current_stock / c.per_day > 60 GROUP BY pr.name, r.product_id
   UNION ALL
   SELECT 'H1', 'orange', 'thresholds_missing', 'Products',
     count(*) FILTER (WHERE min_stock_threshold > 0) || ' of ' || count(*) || ' products have a minimum stock threshold — the "low stock without order" check is blind for the others',
     NULL, 'H1:thresholds_missing'
   FROM products WHERE deleted_at IS NULL AND is_active
   HAVING count(*) FILTER (WHERE min_stock_threshold > 0) < count(*)
   UNION ALL
   SELECT 'H1', 'orange', 'low_stock_no_order', pr.name,
     'Low stock without an open order: ' || round(pr.current_stock, 1) || ' (threshold ' || pr.min_stock_threshold || ')', NULL,
     'H1:low_stock_no_order:' || pr.id
   FROM products pr
   WHERE pr.deleted_at IS NULL AND pr.is_active AND pr.min_stock_threshold > 0 AND pr.current_stock <= pr.min_stock_threshold
     AND NOT EXISTS (SELECT 1 FROM purchase_order_items poi JOIN purchase_orders po ON po.id = poi.po_id
                      WHERE poi.product_id = pr.id AND po.deleted_at IS NULL AND po.status NOT IN ('cancelled','received','closed'))
   UNION ALL
   ---------------- H3 inventaires ----------------
   SELECT 'H3', CASE WHEN abs(sum(i.variance * pr.cost_price)) >= 500000 THEN 'red' ELSE 'orange' END, 'count_variance', coalesce(n.n, '?'),
     'Stock count ' || ic.count_number || ' finalized ' || ic.finalized_at::date || ': valued variance ' || round(sum(i.variance * pr.cost_price))
       || ' — largest: ' || (SELECT string_agg(x, ', ') FROM (
            SELECT pr2.name || ' ' || round(i2.variance, 1) x FROM inventory_count_items i2 JOIN products pr2 ON pr2.id = i2.product_id
             WHERE i2.count_id = ic.id ORDER BY abs(i2.variance * pr2.cost_price) DESC NULLS LAST LIMIT 3) t),
     round(sum(i.variance * pr.cost_price)), 'H3:count_variance:' || ic.id
   FROM inventory_counts ic JOIN inventory_count_items i ON i.count_id = ic.id JOIN products pr ON pr.id = i.product_id
   LEFT JOIN names n ON n.id = ic.finalized_by
   WHERE ic.finalized_at >= v_d0 AND ic.finalized_at < v_d1 GROUP BY ic.id, ic.count_number, ic.finalized_at, n.n
   UNION ALL
   ---------------- H4 marges ----------------
   SELECT 'H4', CASE WHEN ma.expected_margin_pct < 0 THEN 'red' ELSE 'orange' END, 'low_margin', pr.name,
     'Margin ' || round(ma.expected_margin_pct, 1) || '% (target ' || round(ma.target_margin_pct, 1) || '%) — cost '
       || round(ma.cost_per_unit) || ', price ' || round(ma.selling_price),
     NULL, 'H4:low_margin:' || ma.product_id
   FROM margin_alerts ma JOIN products pr ON pr.id = ma.product_id
   WHERE ma.acknowledged_at IS NULL AND pr.deleted_at IS NULL AND pr.is_active
   UNION ALL
   ---------------- H5 comptabilité ----------------
   SELECT 'H5', CASE WHEN min(e.submitted_at) < now() - interval '7 days' THEN 'red' ELSE 'orange' END, 'expenses_pending', '-',
     count(*) || ' expenses awaiting approval, total ' || round(sum(e.amount)) || ' (oldest ' || min(e.submitted_at)::date || ')',
     sum(e.amount), 'H5:expenses_pending'
   FROM expenses e WHERE e.deleted_at IS NULL AND e.status = 'submitted' HAVING count(*) > 0
   UNION ALL
   SELECT 'H5', 'orange', 'expenses_no_receipt', coalesce(n.n, '?'),
     count(*) || ' expenses without a receipt (not exempt), total ' || round(sum(e.amount)), sum(e.amount),
     'H5:expenses_no_receipt:' || coalesce(e.created_by::text, '?')
   FROM expenses e LEFT JOIN names n ON n.id = e.created_by
   WHERE e.deleted_at IS NULL AND e.created_at >= v_d0 AND e.created_at < v_d1 AND e.receipt_url IS NULL
     AND NOT coalesce(e.invoice_exempt, false)
   GROUP BY n.n, e.created_by
   UNION ALL
   SELECT 'H5', 'orange', 'expenses_auto_approved', coalesce(n.n, '?'),
     count(*) || ' auto-approved expenses, total ' || round(sum(e.amount)), sum(e.amount),
     'H5:expenses_auto_approved:' || coalesce(e.created_by::text, '?')
   FROM expenses e LEFT JOIN names n ON n.id = e.created_by
   WHERE e.deleted_at IS NULL AND e.created_at >= v_d0 AND e.created_at < v_d1 AND e.auto_approved
   GROUP BY n.n, e.created_by
   UNION ALL
   SELECT 'H5', 'orange', 'periods_open', '-',
     count(*) || ' past fiscal periods still open: ' || string_agg(to_char(fp.period_start, 'YYYY-MM'), ', ' ORDER BY fp.period_start),
     NULL, 'H5:periods_open'
   FROM fiscal_periods fp WHERE fp.status = 'open' AND fp.period_end < date_trunc('month', v_d1)::date - 15 HAVING count(*) > 0
   UNION ALL
   ---------------- H6 tendances par employé ----------------
   SELECT 'H6', 'orange', 'register_actions', coalesce(n.n, '?'),
     'Last 7 days: ' || count(*) FILTER (WHERE al.action IN ('order.cancel_item','order.cancel_unpaid','order.item.update_qty')) || ' line cancellations, '
       || count(*) FILTER (WHERE al.action = 'order.discount_applied') || ' discounts, '
       || count(*) FILTER (WHERE al.action = 'order.payment_method_corrected') || ' payment corrections',
     NULL, 'H6:register_actions:' || coalesce(coalesce(al.metadata->>'acting_cashier_id', al.actor_id::text), '?')
   FROM audit_logs al LEFT JOIN names n ON n.id::text = coalesce(al.metadata->>'acting_cashier_id', al.actor_id::text)
   WHERE al.created_at >= v_d0 AND al.created_at < v_d1
     AND al.action IN ('order.cancel_item','order.cancel_unpaid','order.item.update_qty','order.discount_applied','order.payment_method_corrected')
   GROUP BY n.n, coalesce(al.metadata->>'acting_cashier_id', al.actor_id::text) HAVING count(*) >= 3
   UNION ALL
   SELECT 'H6', CASE WHEN sum(ps.variance_total) <= -100000 THEN 'red' ELSE 'orange' END, 'cash_variance_trend', coalesce(n.n, '?'),
     'Last 7 days: ' || count(*) || ' closes, total variance ' || round(sum(ps.variance_total)) || ', '
       || count(*) FILTER (WHERE ps.variance_total < -20000) || ' shortfalls over 20,000',
     sum(ps.variance_total), 'H6:cash_variance_trend:' || coalesce(ps.closed_by::text, '?')
   FROM pos_sessions ps LEFT JOIN names n ON n.id = ps.closed_by
   WHERE ps.closed_at >= v_d0 AND ps.closed_at < v_d1 GROUP BY n.n, ps.closed_by HAVING abs(sum(ps.variance_total)) >= 30000
   UNION ALL
   SELECT 'H6', 'red', 'owner_pin_use', max(m.n) || ' (PIN)',
     'Last 7 days: ' || count(*) || ' manager PIN approvals. Check that cashiers do not know this PIN.', NULL,
     'H6:owner_pin_use:' || (al.metadata->>'authorized_by')
   FROM audit_logs al JOIN names m ON m.id::text = al.metadata->>'authorized_by'
   WHERE al.created_at >= v_d0 AND al.created_at < v_d1 AND m.owner
   GROUP BY al.metadata->>'authorized_by' HAVING count(*) >= 10
  )
  SELECT jsonb_agg(jsonb_build_object('ctl', ctl, 'sev', sev, 'kind', kind, 'subject', subject,
                                      'detail', detail, 'amount', amount, 'key', key))
    INTO v FROM f;
  RETURN jsonb_build_object('period_start', v_d0, 'period_end', v_d1 - 1,
                            'findings', public._controls_attach_explanations_v1(v, v_d1 - 1));
END $$;

REVOKE ALL ON FUNCTION public.controls_weekly_v1(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.controls_weekly_v1(date) TO authenticated;
COMMENT ON FUNCTION public.controls_weekly_v1(date) IS
  'ADR-060 — contrôles hebdomadaires H1-H6 sur les 7 jours avant p_end (aujourd''hui par défaut). Lecture seule, SUPER_ADMIN seulement.';
