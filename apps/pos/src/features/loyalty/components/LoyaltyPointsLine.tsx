// apps/pos/src/features/loyalty/components/LoyaltyPointsLine.tsx
//
// ADR-064 — prévision des points du ticket et montant qui manque pour le point
// suivant (« Le client voit combien il lui manque »). Affichée même à 0 point :
// c'est elle qui pousse à ajouter un article. Le serveur fait foi au paiement.
import { Star } from 'lucide-react';
import { formatIdr } from '@breakery/utils';
import type { LoyaltyPreview } from '../hooks/useLoyaltyPreview';

interface LoyaltyPointsLineProps {
  preview: LoyaltyPreview;
}

export function LoyaltyPointsLine({ preview }: LoyaltyPointsLineProps) {
  const { points, toNext } = preview;
  return (
    <div className="text-xs text-text-secondary" data-testid="loyalty-points-line">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1">
          <Star className="h-3 w-3 text-gold" aria-hidden />
          Points to earn
        </span>
        <span className="font-mono tabular-nums text-gold font-semibold">{points} pts</span>
      </div>
      <p className="text-text-muted">
        <span className="font-mono tabular-nums">{formatIdr(toNext)}</span> more for the next point
      </p>
    </div>
  );
}
