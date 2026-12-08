// ADR-058, lot L3 — charge utile de `get_display_day_review_v1` pour les tests
// de la revue du comptage (forme de la migration 20261207000022).

export function reviewPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    business_day: '2026-12-06',
    count_active: false,
    closing: {
      closing_id: 'closing-1', latest_closing_id: 'closing-2', revision: 2,
      recorded_by: 'cashier', recorded_by_name: 'Ayu', recorded_at: '2026-12-06T13:00:00Z',
      corrected_at: '2026-12-06T14:00:00Z', complete: false,
      history: [
        { closing_id: 'closing-1', revision: 1, recorded_by: 'cashier', recorded_by_name: 'Ayu', recorded_at: '2026-12-06T13:00:00Z', correction_reason: null },
        { closing_id: 'closing-2', revision: 2, recorded_by: 'owner', recorded_by_name: 'Mamat', recorded_at: '2026-12-06T14:00:00Z', correction_reason: 'Tray found' },
      ],
    },
    items: [
      {
        product_id: 'croissant', product_name: 'Croissant', unit: 'pcs', reference_basis: 'display',
        day_end_rule: 'freeze', count_mode: 'required', product_day_end_rule: 'freeze', product_count_mode: 'required',
        expected_qty: 12, counted_qty: 9, corrected_qty: 10, variance: -2, missing_qty: 2, transfer_qty: 10,
        rule_loss: null,
        remark: {
          waste_reason: 'damaged', note: 'Dropped tray', missing_qty: 3, recorded_by: 'cashier', recorded_by_name: 'Ayu',
          recorded_at: '2026-12-06T13:05:00Z', declaration_id: 'decl-remark', declaration_status: 'pending',
          declaration_quantity: 3, reviewed_at: null, rejection_reason: null,
        },
      },
      {
        product_id: 'sausage', product_name: 'Sausage Roll', unit: 'pcs', reference_basis: 'display',
        day_end_rule: 'discard', count_mode: 'required', product_day_end_rule: 'discard', product_count_mode: 'required',
        expected_qty: 4, counted_qty: 4, corrected_qty: 4, variance: 0, missing_qty: 0, transfer_qty: 0,
        rule_loss: {
          quantity: 4, reason_code: 'leftover', reason: 'leftover', declaration_id: 'decl-loss',
          declaration_status: 'approved', reviewed_at: '2026-12-07T01:00:00Z', rejection_reason: null,
        },
        remark: null,
      },
      {
        product_id: 'cheesecake', product_name: 'Lemon cheesecake', unit: 'pcs', reference_basis: 'display',
        day_end_rule: 'keep', count_mode: 'optional', product_day_end_rule: 'keep', product_count_mode: 'optional',
        expected_qty: 5, counted_qty: 3, corrected_qty: 3, variance: -2, missing_qty: 2, transfer_qty: 0,
        rule_loss: null, remark: null,
      },
    ],
    delight_reserve_created: [
      { business_day: '2026-12-07', product_id: 'almond', product_name: 'Croissant Almond', quantity_in: 6,
        quantity_sold: 2, quantity_expired: 0, quantity_left: 4, source_closing_id: 'closing-1' },
    ],
    delight_reserve_of_day: [],
    replay_shortfalls: [
      { audit_id: 'audit-1', product_id: 'almond', product_name: 'Croissant Almond', requested: 2, taken_from_reserve: 1,
        shortfall: 1, reference_type: 'order', reference_id: 'order-1', order_number: 'ORD-0042', actor_id: 'cashier',
        recorded_at: '2026-12-06T02:00:00Z' },
    ],
    ...overrides,
  };
}
