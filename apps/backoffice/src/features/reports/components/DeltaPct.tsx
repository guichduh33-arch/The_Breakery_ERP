// apps/backoffice/src/features/reports/components/DeltaPct.tsx
//
// S29 Wave 5.1 — delta % indicator. Green if up, red if down, '—' if previous=0.
//
// Lot F6-04 (audit Finance 2026-11-30) — une hausse n'est pas toujours une
// bonne nouvelle : sur une ligne de COÛT (COGS, charges) ou de PASSIF, monter
// est défavorable. `invert` retourne la COULEUR, jamais le signe : « +12,0 % »
// reste le fait, la teinte dit s'il est bon. Un écart nul ne dit rien : il est
// masqué au lieu d'afficher un « 0,0 % » gris qui se lit comme une donnée.

import { formatDelta } from '@breakery/domain';
import { formatPercent } from '@breakery/utils';

export interface DeltaPctProps {
  current:  number;
  previous: number;
  /** Hausse défavorable (coût, passif) : rouge à la hausse, vert à la baisse. */
  invert?: boolean;
  /** Optional className override. */
  className?: string;
}

export function DeltaPct({ current, previous, invert = false, className }: DeltaPctProps): JSX.Element | null {
  const { pct, sign } = formatDelta(current, previous);
  if (pct === null) {
    return <span className={`text-xs text-text-secondary ${className ?? ''}`} data-testid="delta-pct">—</span>;
  }
  // Écart nul : rien à signaler, rien à afficher.
  if (sign === 0) return null;
  const favourable = invert ? sign < 0 : sign > 0;
  const color = favourable ? 'text-success' : 'text-danger';
  const signStr = sign > 0 ? '+' : '';
  return (
    // Lot F8-09 (audit Finance 2026-11-30) : un écart est un chiffre — mono tabulaire.
    <span
      className={`font-data text-xs tabular-nums ${color} ${className ?? ''}`}
      data-testid="delta-pct"
      data-favourable={favourable ? 'true' : 'false'}
    >
      {signStr}{formatPercent(pct * 100)}
    </span>
  );
}
