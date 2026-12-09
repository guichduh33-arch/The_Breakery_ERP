// ADR-066 — onglet « Payroll deduction » : choix des commandes, garde du
// formulaire, second profil au-dessus du seuil, appel transmis et refus traduits.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PayrollDeductionTab, payrollErrorMessage } from '../customer-detail/PayrollDeductionTab.js';

const mutate = vi.fn();
let mockError: Error | null = null;
let mockOrders = [
  { id: 'o-1', order_number: 'P0111', outstanding_at: '2026-11-01T08:45:00+08:00', status: 'pending_payment', total: 300000, paid: 0, due: 300000 },
  { id: 'o-2', order_number: 'T1051', outstanding_at: '2026-11-05T13:06:00+08:00', status: 'draft', total: 900000, paid: 0, due: 900000 },
];

vi.mock('@/features/customers/hooks/usePayrollDeduction.js', () => ({
  usePayrollDeductionContext: () => ({
    isLoading: false, isError: false, refetch: vi.fn(),
    data: {
      open_orders: mockOrders,
      employees: [{ id: 'u-1', full_name: 'mamat', employee_code: 'EMP-001' }],
      deductions: [],
    },
  }),
  useSettleByPayroll: () => ({ mutate, isPending: false, error: mockError }),
}));

vi.mock('@/components/SecondApproverField.js', () => ({
  SecondApproverField: () => <div data-testid="second-approver-field" />,
}));

vi.mock('@/stores/authStore.js', () => ({
  useAuthStore: (selector: (s: { hasPermission: (c: string) => boolean }) => unknown) =>
    selector({ hasPermission: () => true }),
}));

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter><PayrollDeductionTab customerId="c-1" /></MemoryRouter>
    </QueryClientProvider>,
  );
}

function fillForm(): void {
  fireEvent.change(screen.getByLabelText('Employee'), { target: { value: 'u-1' } });
  fireEvent.change(screen.getByLabelText('Your PIN'), { target: { value: '123456' } });
}

describe('PayrollDeductionTab', () => {
  beforeEach(() => {
    mutate.mockReset();
    mockError = null;
    mockOrders = mockOrders.slice(0, 2);
  });

  it('lists the unpaid orders, the draft included', () => {
    renderTab();
    expect(screen.getByText('P0111')).toBeInTheDocument();
    expect(screen.getByText('T1051')).toBeInTheDocument();
  });

  it('keeps the button disabled until orders, employee and PIN are given', () => {
    renderTab();
    const button = screen.getByRole('button', { name: 'Deduct from pay' });
    expect(button).toBeDisabled();
    fillForm();
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Deduct P0111'));
    expect(button).toBeEnabled();
    expect(screen.queryByTestId('second-approver-field')).not.toBeInTheDocument();
  });

  it('asks for a second approval above IDR 1,000,000', () => {
    renderTab();
    fillForm();
    fireEvent.click(screen.getByLabelText('Select all unpaid orders'));
    expect(screen.getByTestId('second-approver-field')).toBeInTheDocument();
    // 1 200 000 : sans second profil, l'envoi reste bloqué.
    expect(screen.getByRole('button', { name: 'Deduct from pay' })).toBeDisabled();
  });

  it('sends the selected orders, the employee, the payroll date and the PIN', () => {
    renderTab();
    fillForm();
    fireEvent.change(screen.getByLabelText('Payroll date'), { target: { value: '2026-12-05' } });
    fireEvent.click(screen.getByLabelText('Deduct P0111'));
    fireEvent.click(screen.getByRole('button', { name: 'Deduct from pay' }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0]![0]).toEqual({
      employeeId: 'u-1', orderIds: ['o-1'], entryDate: '2026-12-05',
      note: 'Payroll deduction', managerPin: '123456',
    });
  });

  it('shows a server refusal in English', () => {
    mockError = new Error('entry_date_before_sale');
    renderTab();
    expect(screen.getByRole('alert')).toHaveTextContent('The payroll date cannot be earlier than the selected orders.');
  });

  it('says so when the customer owes nothing', () => {
    mockOrders = [];
    renderTab();
    expect(screen.getByText('No unpaid order for this customer.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deduct from pay' })).not.toBeInTheDocument();
  });
});

describe('payrollErrorMessage', () => {
  it('translates known codes, a closed period and the second-approval refusals', () => {
    expect(payrollErrorMessage('invalid_pin')).toBe('Invalid PIN.');
    expect(payrollErrorMessage('second_approver_required')).toContain('second person');
    expect(payrollErrorMessage('fiscal_period_closed: 2026-11')).toContain('period');
    expect(payrollErrorMessage('something else')).toBe('something else');
  });
});
