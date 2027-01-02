// apps/pos/src/features/discounts/hooks/useApplyCartDiscount.ts
import { useState } from 'react';
import { calculateCartTotals } from '@breakery/domain';
import type { Discount } from '@breakery/domain';
import { useCartStore } from '@/stores/cartStore';
import { useTaxConfig } from '@/features/settings/hooks/useTaxConfig';
import { useLoyaltyConfig } from '@/features/settings/hooks/useLoyaltyConfig';
import { useVerifyManagerPin } from './useVerifyManagerPin';

export interface ApplyCartDiscountState {
  discountModalOpen: boolean;
  pinModalOpen: boolean;
  base: number;
  openDiscountModal: () => void;
  closeDiscountModal: () => void;
  onConfirm: (d: Discount) => void;
  onRequireAuthorization: () => Promise<string | null>;
  onPinVerified: (userId: string) => void;
  onPinClose: () => void;
  verifyFn: ReturnType<typeof useVerifyManagerPin>;
}

export function useApplyCartDiscount(): ApplyCartDiscountState {
  const cart = useCartStore((s) => s.cart);
  const setCartDiscount = useCartStore((s) => s.setCartDiscount);
  const verifyFn = useVerifyManagerPin();

  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinResolver, setPinResolver] = useState<((id: string | null) => void) | null>(null);

  // ADR-013 D11 — base de la remise panier = items − promo − redemption
  // (ordre canonique du domaine : la remise s'applique sur le post-redemption).
  // Taux serveur (useTaxConfig), plus de DEFAULT_TAX_RATE hardcodé.
  // ADR-064 — le rachat est valorisé en bons, selon les réglages fidélité.
  const { taxRate } = useTaxConfig();
  const totals = calculateCartTotals(cart, taxRate, true, useLoyaltyConfig());
  const redemption = totals.redemption_amount;
  const base = Math.max(0, totals.subtotal - (cart.promotionTotal ?? 0) - redemption);

  function openDiscountModal() { setDiscountModalOpen(true); }
  function closeDiscountModal() { setDiscountModalOpen(false); }

  function onConfirm(d: Discount) {
    setCartDiscount(d);
    setDiscountModalOpen(false);
  }

  function onRequireAuthorization(): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      setPinModalOpen(true);
      setPinResolver(() => resolve);
    });
  }

  function onPinVerified(userId: string) {
    pinResolver?.(userId);
    setPinResolver(null);
    setPinModalOpen(false);
  }

  function onPinClose() {
    pinResolver?.(null);
    setPinResolver(null);
    setPinModalOpen(false);
  }

  return {
    discountModalOpen,
    pinModalOpen,
    base,
    openDiscountModal,
    closeDiscountModal,
    onConfirm,
    onRequireAuthorization,
    onPinVerified,
    onPinClose,
    verifyFn,
  };
}
