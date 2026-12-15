// ADR-074 — extras posés sur des articles déjà envoyés (mode ajout).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabletExtraAdd } from '@breakery/domain';
import { useTabletCartStore } from '@/stores/tabletCartStore';

vi.mock('@/features/audit/emitPosEvent', () => ({ emitPosEvent: vi.fn() }));

const cheese = { group_name: 'Extra', option_label: 'Cheese', price_adjustment: 5000 };
const extra = (modifiers = [cheese]): TabletExtraAdd => ({
  order_item_id: 'oi-1', product_id: 'p1', name: 'Sandwich', quantity: 1, modifiers,
});

beforeEach(() => {
  useTabletCartStore.getState().clearCart();
});

function enterAppend() {
  useTabletCartStore.getState().setAppendTarget({ id: 'order-1', orderNumber: '#0042', tableNumber: '4' });
}

describe('extras après envoi', () => {
  it('ne s’applique qu’en mode ajout', () => {
    useTabletCartStore.getState().setExtra(extra());
    expect(useTabletCartStore.getState().extras).toEqual([]);
  });

  it('une entrée par ligne : la nouvelle saisie remplace, une saisie vide retire', () => {
    enterAppend();
    useTabletCartStore.getState().setExtra(extra());
    useTabletCartStore.getState().setExtra(extra([cheese, cheese]));
    expect(useTabletCartStore.getState().extras).toHaveLength(1);
    expect(useTabletCartStore.getState().extras[0]?.modifiers).toHaveLength(2);
    useTabletCartStore.getState().setExtra(extra([]));
    expect(useTabletCartStore.getState().extras).toEqual([]);
  });

  it('part avec la tentative d’envoi et se fige pendant celle-ci', () => {
    enterAppend();
    useTabletCartStore.getState().setExtra(extra());
    const attempt = useTabletCartStore.getState().beginSend('w1', true);
    expect(attempt.cart.extras).toEqual([extra()]);
    expect(attempt.appendToOrderId).toBe('order-1');
    useTabletCartStore.getState().removeExtra('oi-1');
    expect(useTabletCartStore.getState().extras).toHaveLength(1);
  });

  it('quitter le mode ajout efface les extras', () => {
    enterAppend();
    useTabletCartStore.getState().setExtra(extra());
    useTabletCartStore.getState().setAppendTarget(null);
    expect(useTabletCartStore.getState().extras).toEqual([]);
  });
});
