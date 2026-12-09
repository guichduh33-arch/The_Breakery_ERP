import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RedeemPointsModal } from '../RedeemPointsModal.js';

// ADR-064 — le caissier choisit des bons (10 pts = 30 000 IDR par défaut).
const more = () => fireEvent.click(screen.getByRole('button', { name: 'One voucher more' }));
const less = () => fireEvent.click(screen.getByRole('button', { name: 'One voucher less' }));
const count = () => screen.getByTestId('voucher-count').textContent;

describe('RedeemPointsModal', () => {
  const baseProps = {
    open: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    customerBalance: 25,
    itemsTotal: 100_000,
  };

  it('shows the balance and the vouchers it holds', () => {
    render(<RedeemPointsModal {...baseProps} />);
    expect(screen.getByText(/25 pts/)).toBeInTheDocument();
    expect(screen.getByText(/2 vouchers of 30[.,]000 IDR \(10 pts each\)/)).toBeInTheDocument();
  });

  it('steps vouchers and shows their value and points', () => {
    render(<RedeemPointsModal {...baseProps} />);
    more();
    expect(count()).toBe('1');
    expect(screen.getByText(/30[.,]000 IDR/, { selector: 'span' })).toBeInTheDocument();
    more();
    expect(count()).toBe('2');
    expect(screen.getByText(/20 pts/)).toBeInTheDocument();
    less();
    expect(count()).toBe('1');
  });

  it('caps at the vouchers the balance holds', () => {
    render(<RedeemPointsModal {...baseProps} />);
    more(); more(); more();
    expect(count()).toBe('2');
    expect(screen.getByRole('button', { name: 'One voucher more' })).toBeDisabled();
  });

  it('caps at the order total', () => {
    render(<RedeemPointsModal {...baseProps} customerBalance={100} itemsTotal={65_000} />);
    more(); more(); more();
    expect(count()).toBe('2');
  });

  it('explains when no voucher fits the order', () => {
    render(<RedeemPointsModal {...baseProps} itemsTotal={20_000} />);
    expect(screen.getByText('The order total is below one voucher.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'One voucher more' })).toBeDisabled();
  });

  it('explains when the balance is below one voucher', () => {
    render(<RedeemPointsModal {...baseProps} customerBalance={7} />);
    expect(screen.getByText('Not enough points: a voucher needs 10 pts.')).toBeInTheDocument();
  });

  it('Confirm is disabled with no voucher', () => {
    render(<RedeemPointsModal {...baseProps} />);
    expect(screen.getByRole('button', { name: /Confirm/i })).toBeDisabled();
  });

  it('confirms the points of the chosen vouchers', () => {
    const onConfirm = vi.fn();
    render(<RedeemPointsModal {...baseProps} onConfirm={onConfirm} />);
    more(); more();
    fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
    expect(onConfirm).toHaveBeenCalledWith(20);
  });

  it('follows the configured voucher', () => {
    const onConfirm = vi.fn();
    render(
      <RedeemPointsModal
        {...baseProps}
        onConfirm={onConfirm}
        config={{ trancheAmount: 50_000, pointsPerVoucher: 5, voucherValue: 20_000 }}
      />,
    );
    more(); more(); more();
    fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
    expect(onConfirm).toHaveBeenCalledWith(15);
  });

  it('calls onClose when Cancel is pressed', () => {
    const onClose = vi.fn();
    render(<RedeemPointsModal {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(onClose).toHaveBeenCalled();
  });
});
