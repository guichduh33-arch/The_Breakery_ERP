// apps/backoffice/src/features/reports/components/DeltaPct.tsx
//
// S29 Wave 5.1 — delta % indicator. Green if up, red if down, '—' if previous=0.

import { formatDelta } from '@breakery/domain';
import { formatPercent } from '@breakery/utils';

export interface DeltaPctProps {
  current:  number;
  previous: number;
  /** Optional className override. */
  className?: string;
}

export function DeltaPct({ current, previous, className }: DeltaPctProps): JSX.Element {
  const { pct, sign } = formatDelta(current, previous);
  if (pct === null) {
    return <span className={`text-xs text-text-secondary ${className ?? ''}`} data-testid="delta-pct">—</span>;
  }
  const color = sign > 0 ? 'text-success' : sign < 0 ? 'text-danger' : 'text-text-secondary';
  const signStr = sign > 0 ? '+' : '';
  return (
    // Lot F8-09 (audit Finance 2026-11-30) : un écart est un chiffre — mono tabulaire.
    <span className={`font-data text-xs tabular-nums ${color} ${className ?? ''}`} data-testid="delta-pct">
      {signStr}{formatPercent(pct * 100)}
    </span>
  );
}
