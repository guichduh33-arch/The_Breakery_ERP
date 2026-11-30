// Lot F8-03 (audit Finance 2026-11-30) — « approved » et « paid » portaient le
// même aplat d'or. Chaque état a son ton, et aucun ne remplit en or.
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ExpenseStatusBadge } from '../components/ExpenseStatusBadge.js';

function chip(status: string): HTMLElement {
  const { unmount } = render(<ExpenseStatusBadge status={status} />);
  const el = screen.getByText((_, node) => node?.getAttribute('data-status-tone') !== null && node?.tagName === 'SPAN');
  const clone = el.cloneNode(true) as HTMLElement;
  unmount();
  return clone;
}

describe('ExpenseStatusBadge', () => {
  it('gives approved and paid distinct tones', () => {
    const approved = chip('approved');
    const paid = chip('paid');
    expect(approved.dataset.statusTone).toBe('info');
    expect(paid.dataset.statusTone).toBe('success');
    expect(approved.className).not.toBe(paid.className);
  });

  it('never fills a status with gold', () => {
    for (const status of ['draft', 'submitted', 'approved', 'rejected', 'paid', 'mystery']) {
      expect(chip(status).className).not.toMatch(/bg-gold|text-gold-fg/);
    }
  });

  it('keeps a readable label and a neutral tone for an unknown status', () => {
    const unknown = chip('mystery');
    expect(unknown.dataset.statusTone).toBe('neutral');
    expect(unknown.textContent).not.toBe('');
  });
});
