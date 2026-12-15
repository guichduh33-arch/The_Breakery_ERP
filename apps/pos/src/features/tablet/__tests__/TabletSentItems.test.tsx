// ADR-074 — liste des articles déjà envoyés et bouton « + Extra ».
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ModifierGroup } from '@breakery/domain';
import type { SentOrderItem } from '../hooks/useSentOrderItems';

vi.mock('@/features/audit/emitPosEvent', () => ({ emitPosEvent: vi.fn() }));

const sent: SentOrderItem[] = [
  { id: 'oi-1', product_id: 'p1', name: 'Sandwich', quantity: 2, modifiers: [], category_id: 'c1', extendable: true },
  { id: 'oi-2', product_id: 'p2', name: 'Breakfast combo', quantity: 1, modifiers: [], category_id: null, extendable: false },
];
vi.mock('../hooks/useSentOrderItems', () => ({
  useSentOrderItems: () => ({ data: sent, isError: false }),
}));

const groups: ModifierGroup[] = [
  { group_name: 'Extra', group_sort_order: 1, group_required: false, group_type: 'multi_select', options: [
    { option_label: 'Cheese', option_sort_order: 1, price_adjustment: 5000, is_default: true },
  ] },
  { group_name: 'Size', group_sort_order: 2, group_required: true, group_type: 'single_select', options: [
    { option_label: 'Large', option_sort_order: 1, price_adjustment: 4000, is_default: true },
  ] },
];
vi.mock('@/features/products/hooks/useProductModifiers', () => ({
  useProductModifiers: () => ({ data: groups, isPending: false }),
}));

import { useTabletCartStore } from '@/stores/tabletCartStore';
import { TabletSentItems, extraGroupsOf } from '../components/TabletSentItems';

beforeEach(() => {
  useTabletCartStore.getState().clearCart();
  useTabletCartStore.getState().setAppendTarget({ id: 'order-1', orderNumber: '#0042', tableNumber: '4' });
});

describe('TabletSentItems', () => {
  it('ne propose les extras que sur les lignes éligibles', () => {
    render(<TabletSentItems orderId="order-1" />);
    expect(screen.getByRole('button', { name: 'Add extra to Sandwich' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add extra to Breakfast combo' })).toBeNull();
  });

  it('ouvre les seuls groupes à choix multiple et pose les extras choisis', () => {
    render(<TabletSentItems orderId="order-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Add extra to Sandwich' }));
    const modal = screen.getByTestId('modifier-modal');
    expect(within(modal).queryByText('Size')).toBeNull();
    fireEvent.click(within(modal).getByRole('button', { name: /Cheese/ }));
    fireEvent.click(within(modal).getByRole('button', { name: 'Increase' }));
    fireEvent.click(within(modal).getByTestId('modifier-add-to-cart'));

    const extras = useTabletCartStore.getState().extras;
    expect(extras).toHaveLength(1);
    expect(extras[0]).toMatchObject({ order_item_id: 'oi-1', quantity: 2 });
    expect(extras[0]?.modifiers).toHaveLength(2);
    expect(screen.getByTestId('sent-item-extras-oi-1')).toHaveTextContent('2× Cheese');
  });
});

describe('extraGroupsOf', () => {
  it('ôte obligation et options par défaut', () => {
    const [extra] = extraGroupsOf(groups);
    expect(extraGroupsOf(groups)).toHaveLength(1);
    expect(extra?.group_required).toBe(false);
    expect(extra?.options[0]?.is_default).toBe(false);
  });
});
