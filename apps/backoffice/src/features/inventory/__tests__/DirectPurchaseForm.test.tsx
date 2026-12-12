import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoProductRow } from '@/features/purchasing/hooks/useAllProductsForPO.js';
const mocks = vi.hoisted(() => ({ mutate: vi.fn(), discard: vi.fn(), products: [] as PoProductRow[], productsError: false, suppliersError: false, retryProducts: vi.fn(), retrySuppliers: vi.fn() }));
vi.mock('@/features/purchasing/hooks/useAllProductsForPO.js', () => ({ useAllProductsForPO: () => ({ data: mocks.products, isError: mocks.productsError, refetch: mocks.retryProducts }) }));
vi.mock('../hooks/useInventoryReferenceData.js', () => ({ useInventoryReferenceData: () => ({ isError: mocks.suppliersError, refetch: mocks.retrySuppliers, data: { suppliers: [{ id: 'supplier', name: 'Supplier', code: 'S' }] } }) }));
vi.mock('../hooks/useRecordDirectPurchase.js', async (original) => ({
  ...await original<object>(), useRecordDirectPurchase: () => ({ mutateAsync: mocks.mutate, discard: mocks.discard, isPending: false, progress: { poId: 'po-1', poNumber: 'PO-1' } }),
}));
import DirectPurchaseForm from '../components/DirectPurchaseForm.js';
import { DirectPurchaseError } from '../hooks/useRecordDirectPurchase.js';

function renderForm() {
  return render(<MemoryRouter><DirectPurchaseForm /></MemoryRouter>);
}
const pdf = () => new File(['%PDF'], 'invoice.pdf', { type: 'application/pdf' });

describe('achat direct — prix et reprise', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.productsError = false;
    mocks.suppliersError = false;
    mocks.products = [{ id: 'product', sku: 'FLOUR', name: 'Flour', unit: 'kg', cost_price: 10000,
      defaultPurchaseUnit: 'bag', unitOptions: [{ code: 'kg', factor: 1 }, { code: 'bag', factor: 25 }, { code: 'half', factor: 0.5 }] }];
  });
  function selectProduct() {
    fireEvent.focus(screen.getByRole('combobox', { name: 'Product' }));
    fireEvent.mouseDown(screen.getByRole('option', { name: /Flour/ }));
  }
  function fillPurchase(invoice: File | null = pdf()) {
    selectProduct();
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'supplier' } });
    fireEvent.click(screen.getByLabelText('Unpaid (credit)'));
    if (invoice !== null) fireEvent.change(screen.getByLabelText('Supplier invoice'), { target: { files: [invoice] } });
  }
  it.each([['kg', 10000], ['bag', 250000], ['half', 5000]])('préremplit le coût pour %s', (unit, expected) => {
    mocks.products[0]!.defaultPurchaseUnit = unit;
    renderForm(); selectProduct();
    expect(screen.getByLabelText('Price / unit')).toHaveValue(expected);
  });
  it('convertit un prix saisi selon le ratio des unités', () => {
    renderForm(); selectProduct();
    fireEvent.change(screen.getByLabelText('Price / unit'), { target: { value: '300000' } });
    fireEvent.change(screen.getByLabelText('Purchase unit'), { target: { value: 'kg' } });
    expect(screen.getByLabelText('Price / unit')).toHaveValue(12000);
    fireEvent.change(screen.getByLabelText('Purchase unit'), { target: { value: 'half' } });
    expect(screen.getByLabelText('Price / unit')).toHaveValue(6000);
  });
  it('remplace le prix lors du changement de produit et efface un coût absent', () => {
    mocks.products.push({ ...mocks.products[0]!, id: 'salt', sku: 'SALT', name: 'Salt', cost_price: 2000, defaultPurchaseUnit: 'kg' });
    mocks.products.push({ ...mocks.products[0]!, id: 'water', sku: 'WATER', name: 'Water', cost_price: null });
    renderForm(); selectProduct();
    fireEvent.change(screen.getByRole('combobox', { name: 'Product' }), { target: { value: 'Salt' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Salt/ }));
    expect(screen.getByLabelText('Price / unit')).toHaveValue(2000);
    fireEvent.change(screen.getByRole('combobox', { name: 'Product' }), { target: { value: 'Water' } });
    fireEvent.mouseDown(screen.getByRole('option', { name: /Water/ }));
    expect(screen.getByLabelText('Price / unit')).toHaveValue(null);
  });
  it('affiche les deux erreurs de chargement avec une reprise indépendante', () => {
    mocks.productsError = true;
    mocks.suppliersError = true;
    renderForm();
    expect(screen.getByText('Products could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('Suppliers could not be loaded.')).toBeInTheDocument();
    screen.getAllByRole('button', { name: /try again/i }).forEach((button) => fireEvent.click(button));
    expect(mocks.retryProducts).toHaveBeenCalledOnce();
    expect(mocks.retrySuppliers).toHaveBeenCalledOnce();
  });
  it('exige une facture JPEG ou PDF avant d\'enregistrer', () => {
    renderForm(); fillPurchase(null);
    expect(screen.getByRole('button', { name: 'Record purchase' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Supplier invoice'), { target: { files: [new File(['png'], 'x.png', { type: 'image/png' })] } });
    expect(screen.getByText('Choose a JPEG or PDF invoice.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record purchase' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Supplier invoice'), { target: { files: [pdf()] } });
    expect(screen.getByRole('button', { name: 'Record purchase' })).toBeEnabled();
  });
  it('verrouille les champs et réessaie avec la même clé et le même contenu après erreur', async () => {
    mocks.mutate.mockRejectedValue(new Error('response lost'));
    renderForm(); fillPurchase();
    fireEvent.click(screen.getByRole('button', { name: 'Record purchase' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Quantity')).toBeDisabled();
    expect(screen.getByLabelText('Price / unit')).toBeDisabled();
    expect(screen.getByLabelText('Supplier')).toBeDisabled();
    expect(screen.getByLabelText('Supplier invoice')).toBeDisabled();
    expect(screen.getByText(/Order confirmed: PO-1/)).toBeInTheDocument();
    const original = mocks.mutate.mock.calls[0]?.[0] as { invoice: File };
    expect(original.invoice).toBeInstanceOf(File);
    fireEvent.click(screen.getByRole('button', { name: 'Retry purchase' }));
    await waitFor(() => expect(mocks.mutate).toHaveBeenCalledTimes(2));
    expect(mocks.mutate.mock.calls[1]?.[0]).toEqual(original);
  });
  it('arrête l\'achat sur une facture non vérifiée et renvoie vers la fiche du bon gardé', async () => {
    mocks.mutate.mockRejectedValue(new DirectPurchaseError('verify', 'Review needed. Some order lines are not on the invoice.',
      { poId: 'po-1', poNumber: 'PO-1' }));
    renderForm(); fillPurchase();
    fireEvent.click(screen.getByRole('button', { name: 'Record purchase' }));
    const stopped = await screen.findByTestId('direct-purchase-stopped');
    expect(stopped).toHaveTextContent('Review needed. Some order lines are not on the invoice.');
    expect(screen.getByRole('link', { name: 'Open PO-1' })).toHaveAttribute('href', '/backoffice/purchasing/purchase-orders/po-1');
    expect(screen.queryByRole('button', { name: 'Retry purchase' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start a new purchase' }));
    expect(mocks.discard).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('direct-purchase-stopped')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Quantity')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Record purchase' })).toBeDisabled();
  });
  it('affiche le message de lecture tel quel, sans le confondre avec un refus du fournisseur', async () => {
    mocks.mutate.mockRejectedValue(new DirectPurchaseError('verify', 'This file does not look like a supplier invoice. Upload the invoice for this order.'));
    renderForm(); fillPurchase();
    fireEvent.click(screen.getByRole('button', { name: 'Record purchase' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed at verify: This file does not look like a supplier invoice.');
  });
});
