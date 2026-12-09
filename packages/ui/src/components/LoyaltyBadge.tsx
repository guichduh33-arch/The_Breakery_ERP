import type { JSX } from 'react';
import { cn } from '../lib/cn.js';

export interface LoyaltyBadgeProps {
  points: number;
}

// ADR-064 décision 4 — les paliers (Bronze → Platinum) ne changent plus rien :
// le badge ne montre que le solde de points, en teinte or (tokens sémantiques,
// lisibles sous les deux thèmes).
export function LoyaltyBadge({ points }: LoyaltyBadgeProps): JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        'bg-gold-soft text-gold',
      )}
    >
      <span className="font-mono">{points.toLocaleString('id-ID')} pts</span>
    </span>
  );
}
