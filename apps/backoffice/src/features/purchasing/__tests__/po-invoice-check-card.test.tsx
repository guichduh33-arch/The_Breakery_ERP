// ADR-070 — la carte du contrôle de facture : chaque état, l'alerte d'une
// facture illisible, le bouton de lecture selon les droits et le déblocage
// réservé au super admin.

import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { financialTestAuth, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
import type { PurchaseOrderDetail } from '../hooks/usePurchaseOrderDetail.js';
import type { PoInvoiceVerifier } from '../hooks/usePoInvoiceCheck.js';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc, functions: { invoke: vi.fn() } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));

import { PoInvoiceCheckCard } from '../components/PoInvoiceCheckCard.js';
import { PoInvoiceCheckError } from '../hooks/usePoInvoiceCheck.js';

const poId = '00000000-0000-4000-8000-000000000001';
const po = { id: poId, po_number: 'PO-7', status: 'pending', invoice_path: `purchase-orders/${poId}/a.pdf`, invoice_exempt: false } as PurchaseOrderDetail;
const decisive = (over: Record<string, unknown>) => ({
  id: 'check-1', status: 'needs_review', reasons: [], message: null, findings: [], corrections: null,
  override_reason: null, model: 'm', created_at: '2026-12-12T02:00:00Z', actor_name: 'Ayu', ...over,
});
let verification: Record<string, unknown>;
function setState(over: Record<string, unknown>) {
  verification = { po_id: poId, exempt: false, verified: false, has_invoice: true, stale: false, latest: null, decisive: null, ...over };
}
function stubCheck(over: Partial<PoInvoiceVerifier> = {}): PoInvoiceVerifier {
  return { verify: vi.fn(() => Promise.resolve(null)), isPending: false, error: null, ...over };
}
function renderCard(check = stubCheck(), order: PurchaseOrderDetail = po, uploadInputId: string | null = null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return render(<PoInvoiceCheckCard po={order} check={check} uploading={false} uploadInputId={uploadInputId} />, { wrapper: wrap });
}
function grant(perms: string[], role = 'ADMIN') {
  financialTestAuth.setState({
    hasPermission: (p: string) => perms.includes(p),
    user: { ...financialTestAuth.getState().user, role_code: role },
  });
}

beforeEach(() => {
  rpc.mockReset(); resetFinancialSession();
  setState({});
  rpc.mockImplementation((name: string) => Promise.resolve(name === 'get_po_invoice_verification_v1'
    ? { data: verification, error: null } : { data: null, error: { message: 'unexpected' } }));
});

describe('carte du contrôle de facture', () => {
  it('alerte sur une facture illisible et ne propose jamais le déblocage', async () => {
    setState({ decisive: decisive({ status: 'illegible', message: 'The invoice could not be read clearly (blurred).' }) });
    grant(['purchasing.po.read', 'purchasing.po.create'], 'SUPER_ADMIN');
    renderCard();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Upload a sharper photo or the original PDF.');
    expect(alert).toHaveTextContent('(blurred)');
    expect(screen.queryByRole('button', { name: 'Unlock receipt' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify again' })).toBeEnabled();
    // Sans droit de dépôt confirmé par le serveur, pas d'action de redépôt.
    expect(screen.queryByRole('button', { name: 'Upload a new invoice' })).not.toBeInTheDocument();
  });

  it('propose de redéposer une facture illisible quand le serveur l\'autorise, même payée', async () => {
    setState({ decisive: decisive({ status: 'illegible', message: null }) });
    grant(['purchasing.po.read', 'purchasing.po.pay']);
    const input = document.createElement('input');
    input.type = 'file'; input.id = 'invoice-file-input';
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    document.body.appendChild(input);
    renderCard(stubCheck(), { ...po, payment_status: 'paid' } as PurchaseOrderDetail, 'invoice-file-input');
    const alert = await screen.findByTestId('po-invoice-check-illegible');
    fireEvent.click(within(alert).getByRole('button', { name: 'Upload a new invoice' }));
    expect(click).toHaveBeenCalledOnce();
    input.remove();
  });

  it('présente un 409 « déjà vérifiée » comme une information, sans bouton de lecture', async () => {
    setState({ verified: true, decisive: decisive({ status: 'verified', message: 'The invoice matches the order.' }) });
    grant(['purchasing.po.read', 'purchasing.po.create']);
    renderCard(stubCheck({ error: new PoInvoiceCheckError('invoice_already_verified', 'The invoice is already verified.', false) }));
    expect(await screen.findByTestId('po-invoice-check-verified')).toBeInTheDocument();
    const note = screen.getByTestId('po-invoice-check-error');
    expect(note).toHaveAttribute('role', 'status');
    expect(note).toHaveTextContent('The invoice is already verified.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Verify/ })).not.toBeInTheDocument();
  });

  it('montre les écarts d\'une facture à revoir, et le déblocage au seul super admin', async () => {
    setState({ decisive: decisive({ message: 'Review needed. Some invoice lines are not on the order.',
      findings: [{ kind: 'line_not_on_order', label: 'Sugar 1kg', item_id: null, order_value: null, invoice_value: 45000 }] }) });
    grant(['purchasing.po.read'], 'SUPER_ADMIN');
    const view = renderCard();
    expect(await screen.findByText('Review needed. Some invoice lines are not on the order.')).toBeInTheDocument();
    const table = screen.getByTestId('po-invoice-findings');
    expect(table).toHaveTextContent('Sugar 1kg');
    expect(table).toHaveTextContent('Not on the order');
    expect(table).toHaveTextContent('Rp 45.000');
    expect(screen.getByRole('button', { name: 'Unlock receipt' })).toBeInTheDocument();
    view.unmount();

    grant(['purchasing.po.read', 'purchasing.po.edit'], 'ADMIN');
    renderCard();
    await screen.findByText('Review needed. Some invoice lines are not on the order.');
    expect(screen.queryByRole('button', { name: 'Unlock receipt' })).not.toBeInTheDocument();
  });

  it.each([
    ['purchasing.po.create', true], ['purchasing.po.pay', true], ['purchasing.po.edit', true], ['purchasing.po.read', false],
  ])('propose la lecture avec %s : %s', async (perm, shown) => {
    grant(['purchasing.po.read', perm]);
    const check = stubCheck();
    renderCard(check);
    expect(await screen.findByText('The invoice has not been checked yet.')).toBeInTheDocument();
    const button = screen.queryByRole('button', { name: 'Verify invoice' });
    if (!shown) { expect(button).not.toBeInTheDocument(); return; }
    fireEvent.click(button!);
    expect(check.verify).toHaveBeenCalledOnce();
  });

  it('ne propose ni lecture ni déblocage sur un bon annulé', async () => {
    grant(['purchasing.po.read', 'purchasing.po.create'], 'SUPER_ADMIN');
    renderCard(stubCheck(), { ...po, status: 'cancelled' });
    await screen.findByText('The invoice has not been checked yet.');
    expect(screen.queryByRole('button', { name: /Verify/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unlock receipt' })).not.toBeInTheDocument();
  });

  it('dit qu\'un bon exempté n\'est pas contrôlé, sans bouton', async () => {
    setState({ exempt: true, verified: true });
    grant(['purchasing.po.read', 'purchasing.po.create'], 'SUPER_ADMIN');
    renderCard();
    expect(await screen.findByText('Invoice verification does not apply to this order.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('demande le dépôt quand aucune facture valide n\'est jointe', async () => {
    setState({ has_invoice: false });
    renderCard();
    expect(await screen.findByText('Upload the supplier invoice to verify it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Verify/ })).not.toBeInTheDocument();
  });

  it('liste les changements appliqués par une correction, PPN en pourcentage', async () => {
    setState({ verified: true, decisive: decisive({ status: 'corrected', findings: [
      { kind: 'quantity', label: 'Flour', item_id: 'i1', order_value: 10, invoice_value: 12 },
      { kind: 'vat_rate', label: 'VAT rate', item_id: null, order_value: 0, invoice_value: 0.11 },
      { kind: 'line_arithmetic', label: 'Flour', item_id: 'i1', order_value: 1, invoice_value: 2 },
    ] }) });
    renderCard();
    const card = await screen.findByTestId('po-invoice-check-corrected');
    expect(card).toHaveTextContent('Flour — Quantity 10 → 12');
    expect(card).toHaveTextContent('VAT rate 0% → 11%');
    expect(card).not.toHaveTextContent('Line does not add up');
    expect(screen.queryByRole('button', { name: /Verify/ })).not.toBeInTheDocument();
  });

  it('demande une nouvelle lecture quand le bon a changé depuis', async () => {
    setState({ stale: true, decisive: decisive({ status: 'verified', message: 'The invoice matches the order.' }) });
    renderCard();
    expect(await screen.findByText('The order changed after the invoice was checked. Verify it again.')).toBeInTheDocument();
    expect(screen.queryByText('Invoice verified')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify again' })).toBeInTheDocument();
  });

  it('nomme le super admin et le motif d\'un déblocage', async () => {
    setState({ verified: true, decisive: decisive({ status: 'overridden', actor_name: 'Mamat', override_reason: 'Checked by hand' }) });
    renderCard();
    const card = await screen.findByTestId('po-invoice-check-overridden');
    expect(card).toHaveTextContent('Receipt unlocked by Mamat without a verified invoice');
    expect(card).toHaveTextContent('Reason: Checked by hand');
  });

  it('affiche l\'échec technique du dernier essai et la lecture en cours', async () => {
    setState({ latest: { id: 'f1', status: 'failed', reasons: ['service_unavailable'], message: 'The invoice checker is unavailable right now.', created_at: '2026-12-12T03:00:00Z' } });
    const view = renderCard();
    expect(await screen.findByRole('alert')).toHaveTextContent('The invoice checker is unavailable right now.');
    view.unmount();
    renderCard(stubCheck({ isPending: true }));
    expect(await screen.findByText('Verifying invoice… this can take a minute.')).toBeInTheDocument();
  });

  it('débloque sous PIN : un PIN faux ne vide que le PIN et garde la clé', async () => {
    setState({ decisive: decisive({ message: 'Review needed.' }) });
    grant(['purchasing.po.read'], 'SUPER_ADMIN');
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock receipt' }));
    rpc.mockImplementation((name: string) => Promise.resolve(name === 'get_po_invoice_verification_v1'
      ? { data: verification, error: null } : { data: { ok: false, error: 'invalid_pin' }, error: null }));
    fireEvent.change(screen.getByTestId('unlock-receipt-reason'), { target: { value: 'Invoice checked by hand' } });
    fireEvent.change(screen.getByTestId('unlock-receipt-pin'), { target: { value: '111111' } });
    fireEvent.click(screen.getByTestId('unlock-receipt-submit'));
    expect(await screen.findByTestId('unlock-receipt-error')).toHaveTextContent('Wrong PIN. Try again.');
    expect(screen.getByTestId('unlock-receipt-pin')).toHaveValue('');
    expect(screen.getByTestId('unlock-receipt-reason')).toHaveValue('Invoice checked by hand');
    rpc.mockImplementation((name: string) => Promise.resolve(name === 'get_po_invoice_verification_v1'
      ? { data: verification, error: null } : { data: { ok: true, check_id: 'c2', status: 'overridden', replayed: false }, error: null }));
    fireEvent.change(screen.getByTestId('unlock-receipt-pin'), { target: { value: '222222' } });
    fireEvent.click(screen.getByTestId('unlock-receipt-submit'));
    await waitFor(() => expect(screen.queryByTestId('unlock-receipt-pin')).not.toBeInTheDocument());
    const calls = rpc.mock.calls.filter((c) => c[0] === 'override_po_invoice_check_v1').map((c) => c[1] as Record<string, unknown>);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.p_idempotency_key).toBe(calls[1]!.p_idempotency_key);
    expect(calls.map((c) => c.p_manager_pin)).toEqual(['111111', '222222']);
  });
});
