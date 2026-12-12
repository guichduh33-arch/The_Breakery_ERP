import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import type { ReactNode } from 'react';
import { PO_INVOICE_UPLOAD_KEY, usePoInvoice } from '../hooks/usePoInvoice.js';
import { PoInvoiceUploader } from '../components/PoInvoiceUploader.js';
import { PoInvoicePanel } from '../components/PoInvoicePanel.js';
import type { PurchaseOrderDetail } from '../hooks/usePurchaseOrderDetail.js';
import { invoiceFileDigest } from '@/lib/invoiceFiles.js';
import { deferred, financialTestAuth, installFinancialBrowser, resetFinancialSession } from '@/lib/__tests__/financialAttemptTestUtils.js';
import { readFinancialSlot } from '@/lib/pendingFinancialAttempts.js';

const { rpc, upload, download } = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(), download: vi.fn() }));
// `replies` : réponses ponctuelles du droit de dépôt ; `reply` : réponse fixe.
interface AccessStub { allowed: boolean; replies: Promise<unknown>[]; reply: unknown }
const access = vi.hoisted((): AccessStub => ({ allowed: false, replies: [], reply: null }));
vi.mock('@/lib/supabase.js', () => ({ supabase: { rpc, functions: { invoke: download }, storage: { from: () => ({ upload }) } } }));
vi.mock('@/stores/authStore.js', async () => ({ useAuthStore: (await import('@/lib/__tests__/financialAttemptTestUtils.js')).financialTestAuth }));
const poId = '00000000-0000-4000-8000-000000000001';
const scope = { environment: import.meta.env.VITE_SUPABASE_URL as string, profileId: 'profile-a', operation: 'po_invoice' as const, target: poId };
function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
function file(content = 'invoice', type = 'application/pdf') {
  const f = new File([content], 'untrusted.exe', { type });
  Object.defineProperty(f, 'arrayBuffer', { configurable: true, value: () => Promise.resolve(new TextEncoder().encode(content).buffer) });
  return f;
}
async function snapshot(f: File) { return { poId, expectedPath: null, kind: 'attach' as const, mime: 'application/pdf' as const, size: f.size, sha256: await invoiceFileDigest(f) }; }
const po = { id: poId, status: 'pending', invoice_path: 'purchase-orders/' + poId + '/invoice.pdf', invoice_exempt: false } as PurchaseOrderDetail;
let decisiveCheck: Record<string, unknown> | null = null;
function verificationOf(id: unknown) {
  return { po_id: id, exempt: false, verified: false, has_invoice: true, stale: false, latest: decisiveCheck, decisive: decisiveCheck };
}
const uploadCalls = () => rpc.mock.calls.filter((c) => c[0] === 'can_upload_po_invoice_v3');
describe('purchase invoice durable recovery', () => {
  beforeEach(() => {
    vi.restoreAllMocks(); installFinancialBrowser(); resetFinancialSession(); rpc.mockReset(); upload.mockReset(); download.mockReset();
    access.allowed = false; access.replies = []; access.reply = null; decisiveCheck = null;
    vi.stubGlobal('crypto', webcrypto);
    rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
      if (name === 'can_upload_po_invoice_v3') {
        return access.replies.shift() ?? Promise.resolve(access.reply ?? { data: access.allowed, error: null });
      }
      // ADR-070 — la carte du contrôle lit l'état de la facture du bon affiché.
      if (name === 'get_po_invoice_verification_v1') return Promise.resolve({ data: verificationOf(args.p_po_id), error: null });
      return Promise.resolve({ data: { po_id: args.p_po_id, invoice_path: args.p_storage_path ?? null, applied: true, idempotent_replay: false }, error: null });
    });
    upload.mockResolvedValue({ data: {}, error: null });
    // L'aperçu se charge au montage : par défaut, la lecture reste en vol.
    download.mockReturnValue(new Promise(() => undefined));
  });
  it('checks first and uploads only the missing object with a durable UUID and no upsert', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0002', message: 'invoice_object_not_found' } });
    const selected = file(), input = await snapshot(selected);
    const view = renderHook(() => usePoInvoice(poId), { wrapper });
    await act(async () => { await view.result.current.submit(input, selected); });
    expect(rpc).toHaveBeenCalledTimes(2); expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0]![0]).toMatch(new RegExp('^purchase-orders/' + poId + '/[a-f0-9-]+[.]pdf$'));
    expect(upload.mock.calls[0]![2]).toEqual({ upsert: false, contentType: 'application/pdf' });
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]); expect(readFinancialSlot(scope)?.status).toBe('resolved');
  });
  it('replays an upload whose response was lost after reopening without another upload', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Response lost')); const input = await snapshot(file());
    const first = renderHook(() => usePoInvoice(poId), { wrapper });
    await act(async () => { await first.result.current.submit(input); }); first.unmount();
    const next = renderHook(() => usePoInvoice(poId), { wrapper });
    await act(async () => { await next.result.current.submit(input); });
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]); expect(upload).not.toHaveBeenCalled(); expect(readFinancialSlot(scope)?.status).toBe('resolved');
  });
  it('rejects a changed reselected file without another request', async () => {
    rpc.mockRejectedValueOnce(new Error('Response lost')); const input = await snapshot(file());
    const view = renderHook(() => usePoInvoice(poId), { wrapper });
    await act(async () => { await view.result.current.submit(input); });
    await act(async () => { await view.result.current.submit(input, file('changed')); });
    expect(rpc).toHaveBeenCalledOnce(); expect(readFinancialSlot(scope)?.status).toBe('pending');
  });
  it('rejects a PNG before persisting an attempt', async () => {
    render(<PoInvoiceUploader poId={poId} value={null} editable removable onBusyChange={vi.fn()} />, { wrapper });
    fireEvent.change(screen.getByLabelText('Invoice file'), { target: { files: [file('png', 'image/png')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('JPEG or PDF'); expect(rpc).not.toHaveBeenCalled(); expect(localStorage.length).toBe(0);
  });
  it('keeps an existing invoice locked when the server denies replacement', async () => {
    const view = render(<PoInvoicePanel po={po} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('can_upload_po_invoice_v3', { p_po_id: poId }));
    expect(screen.queryByLabelText('Invoice file')).not.toBeInTheDocument(); expect(screen.queryByText('Remove invoice')).not.toBeInTheDocument();
    view.rerender(<PoInvoicePanel po={{ ...po, invoice_path: null }} hasPayments fullyPaid paymentsKnown onBusyChange={vi.fn()} />);
    expect(screen.queryByLabelText('Invoice file')).not.toBeInTheDocument();
  });
  it('permits a missing invoice after partial payment when confirmed by the server', async () => {
    access.allowed = true;
    render(<PoInvoicePanel po={{ ...po, invoice_path: null }} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByLabelText('Invoice file')).toBeInTheDocument(); expect(screen.queryByText('Remove invoice')).not.toBeInTheDocument();
  });
  it('reads an invoice as soon as the server confirms it is attached (ADR-070)', async () => {
    access.allowed = true;
    render(<PoInvoicePanel po={{ ...po, invoice_path: null }} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    fireEvent.change(await screen.findByLabelText('Invoice file'), { target: { files: [file()] } });
    await waitFor(() => expect(download).toHaveBeenCalledWith('verify-po-invoice', {
      body: { po_id: poId }, headers: { 'x-session-token': 'session-a-secret', 'x-idempotency-key': expect.any(String) as string } }));
    expect(rpc).toHaveBeenCalledWith('set_po_invoice_v3', expect.objectContaining({ p_po_id: poId }));
    expect(await screen.findByText('Verifying invoice… this can take a minute.')).toBeInTheDocument();
  });
  it('does not read the invoice of an exempt purchase order', async () => {
    access.allowed = true;
    render(<PoInvoicePanel po={{ ...po, invoice_path: null, invoice_exempt: true }} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    fireEvent.change(await screen.findByLabelText('Invoice file'), { target: { files: [file()] } });
    expect(await screen.findByText('Invoice change confirmed.')).toBeInTheDocument();
    expect(download.mock.calls.map((c) => String(c[0]))).not.toContain('verify-po-invoice');
  });
  it('does not read the invoice of a purchase order from a financial import', async () => {
    access.allowed = true;
    render(<PoInvoicePanel po={{ ...po, invoice_path: null, financial_import_document_id: 'doc-1' }} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    fireEvent.change(await screen.findByLabelText('Invoice file'), { target: { files: [file()] } });
    expect(await screen.findByText('Invoice change confirmed.')).toBeInTheDocument();
    expect(download.mock.calls.map((c) => String(c[0]))).not.toContain('verify-po-invoice');
  });
  it('offers a new upload for an illegible invoice on a paid order when the server allows it', async () => {
    decisiveCheck = { id: 'c1', status: 'illegible', reasons: ['illegible'], message: null, created_at: '2026-12-12T02:00:00Z', findings: [] };
    access.allowed = true;
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<PoInvoicePanel po={po} hasPayments fullyPaid paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    const input = await screen.findByLabelText('Invoice file');
    fireEvent.click(await screen.findByRole('button', { name: 'Upload a new invoice' }));
    expect(click).toHaveBeenCalledOnce();
    expect(click.mock.contexts[0]).toBe(input);
  });
  it('hides the new upload action for an illegible invoice when the server refuses it', async () => {
    decisiveCheck = { id: 'c1', status: 'illegible', reasons: ['illegible'], message: null, created_at: '2026-12-12T02:00:00Z', findings: [] };
    render(<PoInvoicePanel po={po} hasPayments fullyPaid paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByTestId('po-invoice-check-illegible')).toBeInTheDocument();
    await waitFor(() => expect(uploadCalls()).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Upload a new invoice' })).not.toBeInTheDocument();
  });
  it.each([false, true])('allows server-confirmed repair of a non-null reference after payment (fully paid: %s)', async fullyPaid => {
    access.allowed = true;
    render(<PoInvoicePanel po={po} hasPayments fullyPaid={fullyPaid} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByLabelText('Invoice file')).toBeEnabled();
    expect(screen.queryByText('Remove invoice')).not.toBeInTheDocument();
  });
  it.each([null, 'true', { allowed: true }])('keeps upload closed for an invalid server result %j', async data => {
    access.reply = { data, error: null };
    render(<PoInvoicePanel po={po} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByRole('alert')).toHaveTextContent('availability could not be checked');
    expect(screen.queryByLabelText('Invoice file')).not.toBeInTheDocument();
  });
  it('keeps upload closed on server error and allows a fresh check', async () => {
    access.replies.push(Promise.resolve({ data: null, error: { message: 'unavailable' } }));
    access.allowed = true;
    render(<PoInvoicePanel po={po} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    fireEvent.click(await screen.findByRole('button', { name: 'Check invoice upload availability' }));
    expect(await screen.findByLabelText('Invoice file')).toBeEnabled();
  });
  it('withdraws previously granted upload access if the next server check fails', async () => {
    access.allowed = true;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><PoInvoicePanel po={po} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} /></QueryClientProvider>);
    expect(await screen.findByLabelText('Invoice file')).toBeEnabled();
    access.reply = { data: null, error: { message: 'unavailable' } };
    await act(async () => { await client.invalidateQueries({ queryKey: PO_INVOICE_UPLOAD_KEY }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('availability could not be checked');
    expect(screen.queryByLabelText('Invoice file')).not.toBeInTheDocument();
  });
  it('discards authorization that finishes after the purchase order changes', async () => {
    const reply = deferred<{ data: boolean; error: null }>();
    access.replies.push(reply.promise);
    const view = render(<PoInvoicePanel po={po} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    await waitFor(() => expect(uploadCalls()).toHaveLength(1));
    view.rerender(<PoInvoicePanel po={{ ...po, id: '00000000-0000-4000-8000-000000000002' }} hasPayments fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />);
    await act(async () => { reply.resolve({ data: true, error: null }); await reply.promise; });
    expect(screen.queryByLabelText('Invoice file')).not.toBeInTheDocument();
  });
  it('shows a PDF invoice inline, privately, and downloads the same file', async () => {
    const create = vi.fn((_b: Blob) => 'blob:private-invoice'), revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create }); Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    download.mockResolvedValue({ data: new Blob(['private']), error: null });
    const view = render(<PoInvoicePanel po={po} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByTitle('Invoice preview')).toHaveAttribute('src', 'blob:private-invoice');
    expect(create.mock.calls[0]![0].type).toBe('application/pdf'); expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(download).toHaveBeenCalledWith('download-po-invoice', { body: { po_id: poId }, headers: { 'x-session-token': 'session-a-secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Download invoice' })); expect(click).toHaveBeenCalledOnce(); expect(download).toHaveBeenCalledOnce();
    view.unmount(); expect(revoke).toHaveBeenCalledWith('blob:private-invoice');
  });
  it('shows a JPEG invoice inline with its image type', async () => {
    const create = vi.fn((_b: Blob) => 'blob:private-image'); Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() }); download.mockResolvedValue({ data: new Blob(['private']), error: null });
    render(<PoInvoicePanel po={{ ...po, invoice_path: 'purchase-orders/' + poId + '/invoice.jpg' }} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    expect(await screen.findByRole('img', { name: 'Supplier invoice' })).toHaveAttribute('src', 'blob:private-image'); expect(create.mock.calls[0]![0].type).toBe('image/jpeg');
  });
  it('discards a preview when the session changes during IO', async () => {
    // Le nouvel opérateur relance sa propre lecture : elle reste en vol, seule l'ancienne est résolue.
    const response = deferred<{ data: Blob; error: null }>(); download.mockReturnValueOnce(response.promise);
    const create = vi.fn(); Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
    render(<PoInvoicePanel po={po} hasPayments={false} fullyPaid={false} paymentsKnown onBusyChange={vi.fn()} />, { wrapper });
    await waitFor(() => expect(download).toHaveBeenCalledOnce()); act(() => { financialTestAuth.setState({ sessionToken: 'new-session' }); });
    await act(async () => { response.resolve({ data: new Blob(['private']), error: null }); await response.promise; }); expect(create).not.toHaveBeenCalled();
  });

  const interruptions = ['session', 'operator', 'target', 'permission'] as const;
  const nextPo = '00000000-0000-4000-8000-000000000002';
  function changeIdentity(kind: typeof interruptions[number], changeTarget: () => void) {
    if (kind === 'target') changeTarget();
    else if (kind === 'permission') financialTestAuth.setState({ hasPermission: () => false });
    else if (kind === 'session') financialTestAuth.setState({ sessionToken: 'replacement-session' });
    else financialTestAuth.setState({ user: { ...financialTestAuth.getState().user, id: 'profile-b' }, sessionToken: 'operator-b-session' });
  }
  it.each(interruptions)('sends nothing when %s changes during file hashing', async kind => {
    const bytes = deferred<ArrayBuffer>(); const selected = file();
    Object.defineProperty(selected, 'arrayBuffer', { value: () => bytes.promise });
    const props = { poId, value: null, editable: true, removable: true, onBusyChange: vi.fn() };
    const view = render(<PoInvoiceUploader {...props} />, { wrapper });
    fireEvent.change(screen.getByLabelText('Invoice file'), { target: { files: [selected] } });
    act(() => { changeIdentity(kind, () => view.rerender(<PoInvoiceUploader {...props} poId={nextPo} />)); });
    await act(async () => { bytes.resolve(new TextEncoder().encode('invoice').buffer); await bytes.promise; });
    expect(rpc).not.toHaveBeenCalled(); expect(upload).not.toHaveBeenCalled(); expect(localStorage.length).toBe(0);
  });
  it.each(interruptions)('preserves the original attempt when %s changes during upload', async kind => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'P0002', message: 'invoice_object_not_found' } });
    const reply = deferred<{ data: object; error: null }>(); upload.mockReturnValue(reply.promise);
    const selected = file(), input = await snapshot(selected);
    const view = renderHook(({ id }) => usePoInvoice(id), { wrapper, initialProps: { id: poId } });
    let task!: ReturnType<typeof view.result.current.submit>;
    act(() => { task = view.result.current.submit(input, selected); });
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    const saved = readFinancialSlot(scope);
    act(() => { changeIdentity(kind, () => view.rerender({ id: nextPo })); });
    await act(async () => { reply.resolve({ data: {}, error: null }); await task; });
    expect(rpc).toHaveBeenCalledOnce(); expect(readFinancialSlot(scope)).toEqual(saved);
    expect(readFinancialSlot(scope)?.status).toBe('pending');
    expect(readFinancialSlot({ ...scope, target: nextPo })).toBeNull();
    expect(readFinancialSlot({ ...scope, profileId: 'profile-b' })).toBeNull();
  });
});
