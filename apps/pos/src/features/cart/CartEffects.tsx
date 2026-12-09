import { usePromotionsAutoEval } from '@/features/promotions/hooks/usePromotionsAutoEval';
import { usePromotionsRealtime } from '@/features/promotions/hooks/usePromotionsRealtime';
import { useCartBroadcast } from '@/features/display/hooks/useCartBroadcast';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { useLoyaltyPreview } from '@/features/loyalty/hooks/useLoyaltyPreview';

/** Keep order effects alive when the responsive cart drawer is closed. */
export function CartEffects() {
  const { taxRate, taxInclusive } = useTaxConfig();
  // ADR-064 — la caisse calcule la prévision, l'écran client ne fait qu'afficher.
  const preview = useLoyaltyPreview();
  usePromotionsAutoEval();
  usePromotionsRealtime();
  useCartBroadcast(taxRate, taxInclusive, preview ? { points: preview.points, to_next: preview.toNext } : null);
  return null;
}
