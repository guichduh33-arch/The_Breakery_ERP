import type { POSStockProductRow } from './hooks/usePOSStockProducts';

/** ADR-058 — d'où vient la marchandise de vitrine, sans aucune quantité. */
export function displayFeedLabel(product: Pick<POSStockProductRow, 'display_feed'>): string {
  return product.display_feed === 'production' ? 'Filled from production' : 'Filled by hand';
}
