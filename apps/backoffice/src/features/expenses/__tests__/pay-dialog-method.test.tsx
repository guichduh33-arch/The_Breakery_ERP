import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { PayDialog } from '../components/PayDialog.js';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('../hooks/useExpenseActions.js', () => ({
 usePayExpense: () => ({ mutateAsync: mutate, isPending: false, error: null }),
}));
// Lot F1 : l'aperçu lit les mappings comptables (comptes réels, avec code).
vi.mock('@/features/accounting-mappings/hooks/useMappings.js', () => ({
 useMappings: () => ({ data: [
  { mapping_key: 'EXPENSE_CASH_OUT', account_code: '1111', account_name: 'Petty Cash' },
  { mapping_key: 'EXPENSE_BANK_OUT', account_code: '1112', account_name: 'Bank Mandiri' },
  { mapping_key: 'EXPENSE_CARD_OUT', account_code: '1112', account_name: 'Bank Mandiri' },
  { mapping_key: 'EXPENSE_AP', account_code: '2141', account_name: 'Accounts Payable - Expenses' },
 ] }),
}));
beforeEach(() => mutate.mockReset().mockResolvedValue({ status: 'paid' }));

function wrap(ui: ReactElement) {
 const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('expense payment method at settlement', () => {
 it('does not submit while the invoice requirement is unresolved', () => {
  wrap(<PayDialog open expenseId="expense-1" recordedPaymentMethod="cash" amount={50000} invoiceBlocked onClose={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Mark paid' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Mark paid' })); expect(mutate).not.toHaveBeenCalled();
 });
 it('rechecks the invoice guard when it changes while the payment dialog is open', async () => {
  const onClose=vi.fn();
  const qc = new QueryClient();
  const view=render(<QueryClientProvider client={qc}><PayDialog open expenseId="expense-1" recordedPaymentMethod="cash" amount={50000} onClose={onClose} /></QueryClientProvider>);
  view.rerender(<QueryClientProvider client={qc}><PayDialog open expenseId="expense-1" recordedPaymentMethod="cash" amount={50000} invoiceBlocked onClose={onClose} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Mark paid'}));expect(mutate).not.toHaveBeenCalled();
  view.rerender(<QueryClientProvider client={qc}><PayDialog open expenseId="expense-1" recordedPaymentMethod="cash" amount={50000} invoiceBlocked={false} onClose={onClose} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Mark paid'}));await waitFor(()=>expect(mutate).toHaveBeenCalledWith({id:'expense-1'}));
 });
 it.each([['cash','Cash'],['transfer','Bank transfer'],['card','Card']])(
  'keeps an approved %s expense on its recorded method', async (method,label) => {
   wrap(<PayDialog open expenseId="expense-1" recordedPaymentMethod={method} amount={50000} onClose={vi.fn()} />);
   expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
   expect(screen.getByText('Recorded payment method')).toBeInTheDocument();
   expect(screen.getByText(label)).toBeInTheDocument();
   fireEvent.click(screen.getByRole('button',{name:'Mark paid'}));
   await waitFor(() => expect(mutate).toHaveBeenCalledWith({ id:'expense-1' }));
  },
 );
 // Lot F1 — `pay_expense_v6` ne poste rien pour une dépense déjà réglée : le dialogue le dit.
 it('says that paying a cash expense posts no journal entry', () => {
  wrap(<PayDialog open expenseId="expense-1" recordedPaymentMethod="cash" amount={50000} onClose={vi.fn()} />);
  expect(screen.getByTestId('pay-no-entry')).toHaveTextContent('No journal entry is posted: the money already left Petty Cash · 1111');
  expect(screen.getByText('Rp 50.000')).toBeInTheDocument();
 });
 // Lot F1 — plus de « cash » choisi à la place de l'utilisateur.
 it('waits for an explicit method before settling a credit expense', async () => {
  wrap(<PayDialog open expenseId="expense-1" recordedPaymentMethod="credit" amount={50000} onClose={vi.fn()} />);
  expect(screen.getByRole('combobox')).toHaveValue('');
  expect(screen.getByRole('button',{name:'Mark paid'})).toBeDisabled();
  expect(screen.queryByTestId('pay-consequence')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'cash'}});
  const panel = screen.getByTestId('pay-consequence');
  expect(panel).toHaveTextContent('Petty Cash · 1111');
  expect(panel).toHaveTextContent('Accounts Payable - Expenses · 2141');
  fireEvent.click(screen.getByRole('button',{name:'Mark paid'}));
  await waitFor(() => expect(mutate).toHaveBeenCalledWith({ id:'expense-1', paymentMethod:'cash' }));
 });
 it.each(['transfer','card'])('allows %s to settle a credit expense', async method => {
  wrap(<PayDialog open expenseId="expense-1" recordedPaymentMethod="credit" amount={50000} onClose={vi.fn()} />);
  fireEvent.change(screen.getByRole('combobox'),{target:{value:method}});
  expect(screen.getByTestId('pay-consequence')).toHaveTextContent('Bank Mandiri · 1112');
  fireEvent.click(screen.getByRole('button',{name:'Mark paid'}));
  await waitFor(() => expect(mutate).toHaveBeenCalledWith({ id:'expense-1',paymentMethod:method }));
 });
});
