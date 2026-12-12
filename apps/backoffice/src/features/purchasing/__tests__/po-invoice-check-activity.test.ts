// ADR-070 — l'historique du bon nomme les trois gestes du contrôle de facture,
// avec les clés réellement écrites dans `audit_logs` par la migration ADR-070.

import { describe, expect, it } from 'vitest';
import { formatCurrency } from '@breakery/utils';
import { buildPoActivity, type PoAuditRow } from '../poActivity.js';

function row(action: string, metadata: PoAuditRow['metadata'], payload: PoAuditRow['payload'] = null): PoAuditRow {
  return { id: 1, action, created_at: '2026-12-12T02:00:00Z', metadata, payload, actor: { full_name: 'Ayu' } };
}

describe('historique — contrôle de la facture', () => {
  it('dit le résultat d\'une lecture et ses motifs, sans code brut', () => {
    const [event] = buildPoActivity([row('po.invoice_checked', {
      po_number: 'PO-7', check_id: 'c1', status: 'needs_review', reasons: ['line_not_on_order', 'brand_new_reason'], model: 'm',
    })]);
    expect(event).toMatchObject({ action: 'Supplier invoice checked', person: 'Ayu',
      detail: 'Review needed · Invoice line not on the order, Brand new reason' });
  });

  it('montre le total avant et après une correction automatique', () => {
    const [event] = buildPoActivity([row('po.invoice_corrected',
      { po_number: 'PO-7', total_amount: 780000, item_count: 2, idempotency_key: 'k', model: 'm' },
      { before: { total_amount: 660000, items: [] }, after: { total_amount: 780000, items: [] } })]);
    expect(event?.action).toBe('Order corrected from the invoice');
    expect(event?.detail).toBe(`Total ${formatCurrency(660000)} → ${formatCurrency(780000)} · 2 line(s)`);
  });

  it('nomme le motif et le contrôle précédent d\'un déblocage', () => {
    const [event] = buildPoActivity([row('po.invoice_check_overridden', {
      po_number: 'PO-7', check_id: 'c2', reason: 'Checked by hand', previous_status: 'needs_review', idempotency_key: 'k',
    })]);
    expect(event).toMatchObject({ action: 'Receipt unlocked without a verified invoice',
      detail: 'Reason: Checked by hand · Previous check: Review needed' });
  });

  it('reste lisible sans contrôle précédent ni motifs', () => {
    const events = buildPoActivity([
      row('po.invoice_check_overridden', { reason: 'No invoice from supplier', previous_status: null }),
      { ...row('po.invoice_checked', { status: 'verified', reasons: [] }), id: 2 },
    ]);
    expect(events.map((e) => e.detail)).toEqual(['Verified', 'Reason: No invoice from supplier']);
  });
});
