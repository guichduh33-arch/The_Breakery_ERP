import { calculateCartTotals } from '@breakery/domain';
import { AdaptiveCartPanel } from '@/components/AdaptiveCartPanel';
import { useCartStore } from '@/stores/cartStore';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { useLoyaltyConfig } from '@/features/settings/hooks/useLoyaltyConfig';
import { ActiveOrderPanel } from './ActiveOrderPanel';

export function ResponsiveOrderPanel({ onDetachCustomer }: { onDetachCustomer: () => void }) {
  const cart = useCartStore((s) => s.cart);
  const { taxRate, taxInclusive } = useTaxConfig();
  const loyaltyConfig = useLoyaltyConfig();
  const totals = calculateCartTotals(cart, taxRate, taxInclusive, loyaltyConfig);
  return <AdaptiveCartPanel count={totals.item_count} total={totals.total} desktopMinWidth={900}>
    <ActiveOrderPanel onDetachCustomer={onDetachCustomer} />
  </AdaptiveCartPanel>;
}
