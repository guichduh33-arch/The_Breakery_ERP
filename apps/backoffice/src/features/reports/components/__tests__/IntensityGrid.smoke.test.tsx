// apps/backoffice/src/features/reports/components/__tests__/IntensityGrid.smoke.test.tsx
//
// Audit des rapports, lot A (2026-12-04) — la matrice d'intensité : le cran
// suit la part du maximum, une cellule vide dit « — » et non « 0 », et le
// tableau garde sa sémantique lignes/colonnes.

import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { IntensityGrid, intensityStep } from '../charts/IntensityGrid.js';

describe('intensityStep', () => {
  it('rend null pour une valeur ou un maximum nuls', () => {
    expect(intensityStep(0, 10)).toBeNull();
    expect(intensityStep(5, 0)).toBeNull();
    expect(intensityStep(-1, 10)).toBeNull();
  });

  it('découpe en quatre crans, le maximum au cran 3', () => {
    expect(intensityStep(1, 10)).toBe(0);
    expect(intensityStep(2.5, 10)).toBe(1);
    expect(intensityStep(5, 10)).toBe(2);
    expect(intensityStep(7.5, 10)).toBe(3);
    expect(intensityStep(10, 10)).toBe(3);
  });
});

describe('IntensityGrid', () => {
  it('rend un vrai tableau : en-têtes, lignes, crans et cellules vides', () => {
    render(
      <IntensityGrid
        columns={['Mon', 'Tue']}
        rowHeader="Hour"
        caption="Orders per hour"
        format={(v) => String(v)}
        rows={[
          { key: '9',  label: '09:00', cells: [{ value: 4, title: 'Monday 09:00' }, { value: 0 }] },
          { key: '10', label: '10:00', cells: [{ value: 1 }, { value: 2 }] },
        ]}
      />,
    );
    const table = screen.getByRole('table', { name: 'Orders per hour' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent))
      .toEqual(['Hour', 'Mon', 'Tue']);
    const rows = within(table).getAllByRole('row').slice(1);
    const first = within(rows[0]!).getAllByRole('cell');
    const max = first[0]?.querySelector('[data-step]');
    expect(max).toHaveAttribute('data-step', '3');
    expect(max).toHaveAttribute('title', 'Monday 09:00');
    expect(max).toHaveTextContent('4');
    const empty = first[1]?.querySelector('[data-step]');
    expect(empty).toHaveAttribute('data-step', 'empty');
    expect(empty).toHaveTextContent('—');
    // 1/4 du maximum → cran 1 ; 2/4 → cran 2.
    const second = within(rows[1]!).getAllByRole('cell');
    expect(second[0]?.querySelector('[data-step]')).toHaveAttribute('data-step', '1');
    expect(second[1]?.querySelector('[data-step]')).toHaveAttribute('data-step', '2');
  });
});
