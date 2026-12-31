// ADR-037 + ADR-070 : aucune réception sans facture déposée ET vérifiée ;
// réception cash avec pièce privée, paiement automatique, facture payée verrouillée.
// Chaque scénario crée son propre PO DEV via l'interface. Aucun solde, compte,
// permission ou fonds n'est créé par la spec ; les écritures métier restent en DEV.
// Sélecteurs issus de POFormDraft, PurchaseOrderDetailPage, ReceiveDialog,
// PoInvoiceUploader et PoInvoiceCheckCard. Aucun contournement du bouton
// Receive désactivé : ni écriture directe, ni déblocage (réservé au super
// admin, que le compte E2E n'est pas).
//
// Prérequis du scénario cash : la lecture automatique de la facture (EF
// `verify-po-invoice`) doit disposer de sa clé sur DEV. Sans elle, le contrôle
// est enregistré en échec (`service_unavailable`), la réception reste
// légitimement bloquée et la spec échoue en le disant.

import { readFile } from 'node:fs/promises';
import { test, expect, type Page, type Response } from '@playwright/test';
import { openBackofficeSession } from './fixtures/auth';

test.use({ baseURL: process.env.E2E_BO_URL, acceptDownloads: true });

const DEV_URL = 'https://ikcyvlovptebroadgtvd.supabase.co';
const ADMIN_PIN = process.env.E2E_PIN_ADMIN ?? '424242';
const VERIFICATION_REQUIRED = 'Verify the supplier invoice before receiving goods.';

interface CreatedPo { poId: string; supplier: string; unit: string; unitCost: number }

function pdfText(value: string): string {
  return value.replace(/[\\()]/g, (c) => `\\${c}`);
}

// PDF déterministe complet : objets, flux, offsets xref et catalogue cohérents.
// Facture de test synthétique, construite depuis le bon créé (TVA 0) pour qu'une
// lecture réelle la rapproche ; aucune facture réelle.
function invoicePdf(lines: readonly string[]): Buffer {
  const text = lines.map((line) => `(${pdfText(line)}) Tj T*`).join(' ');
  const stream = `BT /F1 11 Tf 16 TL 24 300 Td ${text} ET\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 340] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
  ];
  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(document));
    document += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  document += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  document += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document);
}

function matchingInvoice(po: CreatedPo): Buffer {
  const amount = String(po.unitCost);
  return invoicePdf([
    'DEV E2E SUPPLIER INVOICE',
    `Invoice no: DEV-E2E-${po.poId.slice(0, 8).toUpperCase()}`,
    `Date: ${new Date().toISOString().slice(0, 10)}`,
    `Supplier: ${po.supplier}`,
    '',
    `Agar-Agar   qty 1 ${po.unit}   unit price ${amount}   amount ${amount}`,
    '',
    `Subtotal: ${amount}`,
    'VAT: 0',
    `Total due: ${amount}`,
    'Paid in cash',
  ]);
}

function isPoRpc(response: Response, family: string, poId: string): boolean {
  const url = new URL(response.url());
  if (url.origin !== DEV_URL || url.pathname !== `/rest/v1/rpc/${family}`
    || response.request().method() !== 'POST') return false;
  const body: unknown = response.request().postDataJSON();
  return typeof body === 'object' && body !== null && 'p_po_id' in body && body.p_po_id === poId;
}

async function createPo(page: Page, paymentTerms: 'cash' | 'credit'): Promise<CreatedPo> {
  await page.goto('/backoffice/purchasing/purchase-orders/new');
  await expect(page.getByRole('heading', { name: 'New Purchase Order', exact: true })).toBeVisible({ timeout: 30_000 });
  const supplierSelect = page.getByLabel('Supplier', { exact: true });
  await supplierSelect.selectOption({ index: 1 });
  const supplierLabel = (await supplierSelect.locator('option:checked').textContent()) ?? '';
  await page.getByLabel('Payment terms', { exact: true }).selectOption(paymentTerms);
  await page.getByLabel('VAT rate', { exact: true }).fill('0');
  await page.getByLabel('Product for line 1', { exact: true }).selectOption({ label: 'Agar-Agar (CON-002)' });
  await page.getByLabel('Quantity for line 1', { exact: true }).fill(paymentTerms === 'credit' ? '5' : '1');
  // La fixture doit avoir un coût réel positif ; ne pas fabriquer un financement.
  const unitCost = Number(await page.getByLabel('Unit cost for line 1', { exact: true }).inputValue());
  expect(unitCost).toBeGreaterThan(0);
  const unit = await page.getByLabel('Unit for line 1', { exact: true }).inputValue();
  await page.getByRole('button', { name: 'Create purchase order', exact: true }).click();
  await expect(page).toHaveURL(/\/purchasing\/purchase-orders\/[0-9a-f-]{36}$/, { timeout: 25_000 });
  const poId = new URL(page.url()).pathname.split('/').pop();
  if (!poId) throw new Error('The created purchase order has no ID.');
  await expect(page.locator('[data-status="pending"]')).toBeVisible({ timeout: 15_000 });
  return { poId, supplier: supplierLabel.replace(/\s*\([^)]*\)\s*$/, '').trim(), unit, unitCost };
}

async function expectReceiptBlocked(page: Page): Promise<void> {
  const receive = page.getByRole('button', { name: 'Receive', exact: true });
  await expect(receive).toBeDisabled();
  await expect(receive).toHaveAttribute('title', VERIFICATION_REQUIRED);
  await expect(page.getByTestId('po-receive-blocked')).toHaveText(VERIFICATION_REQUIRED);
  await expect(page.getByRole('dialog', { name: 'Receive goods' })).toHaveCount(0);
  // Le compte E2E n'est pas super admin : aucun déblocage ne lui est proposé.
  await expect(page.getByTestId('po-invoice-unlock')).toHaveCount(0);
}

async function receivePo(page: Page, poId: string): Promise<void> {
  await page.getByRole('button', { name: 'Receive', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Receive goods' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  const confirm = dialog.getByRole('button', { name: 'Confirm receipt', exact: true });
  await expect(confirm).toBeEnabled();
  const [response] = await Promise.all([
    page.waitForResponse(res => isPoRpc(res, 'receive_purchase_order_v10', poId), { timeout: 30_000 }),
    confirm.click(),
  ]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'received', idempotent_replay: false });
  await expect(page.locator('[data-status="received"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/je_unbalanced|trigger_failed|invoice_verification_required/i)).not.toBeVisible();
}

test.describe('PO invoice requirements on dev V3', () => {
  test.beforeEach(async ({ page }) => {
    // Échouer AVANT la connexion et toute écriture si la cible n'est pas DEV.
    expect(process.env.VITE_SUPABASE_URL, 'Purchase invoice E2E requires the exact dev V3 target.').toBe(DEV_URL);
    // La configuration déclarée ne suffit pas si un bundle chargé vise une autre base.
    await page.route('https://*.supabase.co/**', async route => {
      if (new URL(route.request().url()).origin !== DEV_URL) {
        await route.abort('blockedbyclient');
        throw new Error('The loaded application requested a Supabase target other than dev V3.');
      }
      await route.continue();
    });
  });

  test('credit PO cannot be received before its invoice is verified', async ({ page }) => {
    test.setTimeout(120_000);
    await openBackofficeSession(page, { pin: ADMIN_PIN });
    await createPo(page, 'credit');
    await expect(page.getByText('No invoice attached.', { exact: true })).toBeVisible();
    await expect(page.getByTestId('po-invoice-check')).toContainText('Upload the supplier invoice to verify it.');
    await expect(page.getByRole('button', { name: 'Record payment', exact: true })).toBeDisabled();
    await expectReceiptBlocked(page);
  });

  test('cash PO requires a verified PDF, receives, downloads identical bytes and locks the paid invoice', async ({ page }) => {
    // La lecture de la facture peut prendre jusqu'à deux minutes.
    test.setTimeout(300_000);
    await openBackofficeSession(page, { pin: ADMIN_PIN });
    const po = await createPo(page, 'cash');
    const { poId } = po;
    const receive = page.getByRole('button', { name: 'Receive', exact: true });
    await expect(page.getByText('No invoice attached.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Record payment', exact: true })).toBeDisabled();
    await expectReceiptBlocked(page);

    // Le dépôt lance la lecture automatique ; la réception attend son verdict.
    const invoice = matchingInvoice(po);
    const input = page.getByLabel('Invoice file', { exact: true });
    await expect(input).toBeEnabled({ timeout: 20_000 });
    const verifyResponse = page.waitForResponse(res => res.url() === `${DEV_URL}/functions/v1/verify-po-invoice`
      && res.request().method() === 'POST', { timeout: 180_000 });
    await input.setInputFiles({ name: 'dev-e2e-invoice.pdf', mimeType: 'application/pdf', buffer: invoice });
    await expect(page.getByText('Invoice change confirmed.', { exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Download invoice', exact: true })).toBeEnabled();
    const verify = await verifyResponse;
    expect(verify.status(), 'verify-po-invoice must answer on dev').toBe(200);
    const check = await verify.json() as { po_id?: unknown; status?: unknown; reasons?: unknown };
    expect(check.po_id).toBe(poId);
    expect(String(check.status), `Invoice check did not pass: ${JSON.stringify(check.reasons)}`
      + ' (service_unavailable = no reading key on dev)').toMatch(/^(verified|corrected)$/);
    await expect(page.getByTestId(/^po-invoice-check-(verified|corrected)$/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('po-receive-blocked')).toHaveCount(0);
    await expect(receive).toBeEnabled();
    await receivePo(page, poId);

    // Recharger les paiements et l'éligibilité depuis le serveur après l'auto-paiement cash.
    const accessResponse = page.waitForResponse(res => isPoRpc(res, 'can_upload_po_invoice_v3', poId), { timeout: 30_000 });
    await page.reload();
    const access = await accessResponse;
    expect(access.status()).toBe(200);
    expect(await access.json()).toBe(false);
    await expect(page.getByText('PAID', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel('Invoice file', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove invoice', exact: true })).toHaveCount(0);

    const [download, response] = await Promise.all([
      page.waitForEvent('download', { timeout: 30_000 }),
      page.waitForResponse(res => res.url() === `${DEV_URL}/functions/v1/download-po-invoice`
        && res.request().method() === 'POST', { timeout: 30_000 }),
      page.getByRole('button', { name: 'Download invoice', exact: true }).click(),
    ]);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(await response.body()).toEqual(invoice);
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const downloadedPath = await download.path();
    if (!downloadedPath) throw new Error('The invoice download was not saved.');
    expect(await readFile(downloadedPath)).toEqual(invoice);
  });
});
