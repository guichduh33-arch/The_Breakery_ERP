import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ModifierGroup, SelectedModifiers } from '@breakery/domain';
import { MAX_OPTION_QUANTITY, ModifierModal } from '../ModifierModal.js';

// Plusieurs unités d'un même extra sur une ligne (« 2× fromage »).

const product = { id: 'p1', name: 'Croissant sandwich', retail_price: 30000 };

const extras: ModifierGroup[] = [
  {
    group_name: 'Extra',
    group_sort_order: 1,
    group_required: false,
    group_type: 'multi_select',
    options: [
      { option_label: 'Cheese', option_sort_order: 1, price_adjustment: 5000, is_default: false },
      { option_label: 'Ham', option_sort_order: 2, price_adjustment: 8000, is_default: false },
    ],
  },
];

function renderModal(
  overrides: Partial<React.ComponentProps<typeof ModifierModal>> = {},
): { onConfirm: ReturnType<typeof vi.fn> } {
  const onConfirm = vi.fn();
  render(
    <ModifierModal
      open
      product={product}
      groups={extras}
      onClose={vi.fn()}
      onConfirm={onConfirm}
      {...overrides}
    />,
  );
  return { onConfirm };
}

function stepper(label: string): HTMLElement {
  return screen.getByRole('group', { name: `${label} quantity` });
}

describe('ModifierModal — quantité par option multi_select', () => {
  it("n'affiche le pas-à-pas qu'une fois l'option choisie", () => {
    renderModal();
    expect(screen.queryByTestId('modifier-qty-Cheese')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Cheese/ }));
    expect(within(stepper('Cheese')).getByText('×1')).toBeInTheDocument();
  });

  it('+ ajoute une unité et le total suit', () => {
    const { onConfirm } = renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Cheese/ }));
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Increase' }));
    fireEvent.click(screen.getByRole('button', { name: /Ham/ }));
    expect(within(stepper('Cheese')).getByText('×2')).toBeInTheDocument();
    // 30 000 + 2 × 5 000 + 8 000
    expect(screen.getAllByText(/48\.000/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('modifier-add-to-cart'));
    const arg = onConfirm.mock.calls[0]?.[0] as SelectedModifiers;
    expect(arg.filter((m) => m.option_label === 'Cheese')).toHaveLength(2);
    expect(arg.filter((m) => m.option_label === 'Ham')).toHaveLength(1);
  });

  it('− retire une unité, puis l’option entière à 1', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Cheese/ }));
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Increase' }));
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Decrease' }));
    expect(within(stepper('Cheese')).getByText('×1')).toBeInTheDocument();
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Decrease' }));
    expect(screen.queryByTestId('modifier-qty-Cheese')).toBeNull();
    expect(screen.getByRole('button', { name: /Cheese/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('retaper la tuile retire toutes les unités de l’option', () => {
    renderModal();
    const tile = screen.getByRole('button', { name: /Cheese/ });
    fireEvent.click(tile);
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Increase' }));
    fireEvent.click(tile);
    expect(screen.queryByTestId('modifier-qty-Cheese')).toBeNull();
  });

  it('plafonne la quantité à MAX_OPTION_QUANTITY', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: /Cheese/ }));
    const plus = within(stepper('Cheese')).getByRole('button', { name: 'Increase' });
    for (let i = 0; i < MAX_OPTION_QUANTITY + 3; i += 1) fireEvent.click(plus);
    expect(within(stepper('Cheese')).getByText(`×${MAX_OPTION_QUANTITY}`)).toBeInTheDocument();
    expect(plus).toBeDisabled();
  });

  it('groupe obligatoire : − ne vide pas le groupe', () => {
    renderModal({ groups: [{ ...extras[0]!, group_required: true }] });
    fireEvent.click(screen.getByRole('button', { name: /Cheese/ }));
    fireEvent.click(within(stepper('Cheese')).getByRole('button', { name: 'Decrease' }));
    expect(within(stepper('Cheese')).getByText('×1')).toBeInTheDocument();
  });

  it('requireSelection bloque la validation tant que rien n’est choisi', () => {
    renderModal({ requireSelection: true, confirmLabel: 'Add extras', subtitle: 'Already sent' });
    const confirm = screen.getByTestId('modifier-add-to-cart');
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveTextContent('Add extras');
    expect(screen.getByText('Already sent')).toBeInTheDocument();
    expect(screen.queryByTestId('modifier-required-hint')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ham/ }));
    expect(confirm).not.toBeDisabled();
  });
});
