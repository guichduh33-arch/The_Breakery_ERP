// ADR-070 — frontière de l'EF verify-po-invoice et lecteur de facture, sans réseau.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleVerifyInvoice, mediaTypeOf, type VerifyDependencies } from '../../functions/verify-po-invoice/handler';
import { blankToNull, buildRequest, classifyError, EXTRACTION_SCHEMA, INVOICE_MODEL, MAX_UNION_FIELDS, parseResponse,
  readInvoice, READ_TIMEOUT_MS, toBase64, type MessagesClient } from '../../functions/verify-po-invoice/reader';
import type { InvoiceExtraction, OrderSnapshot } from '../../functions/verify-po-invoice/evaluate';

type RequestShape = Record<string, unknown> & {
  messages: { content: { type: string; text?: string }[] }[];
};
const PO = '00000000-0000-4000-8000-000000000001';
const KEY = '00000000-0000-4000-8000-0000000000aa';
const ITEM = '00000000-0000-4000-8000-0000000000f1';
const PATH = `purchase-orders/${PO}/invoice.pdf`;

const snapshot: OrderSnapshot = { po_id: PO, po_number: 'PO-1', invoice_path: PATH, fingerprint: 'fp-1',
  editable: true, can_edit: true, discount_amount: 0, vat_rate: 0, delivery_fee: 0, total_amount: 120000,
  items: [{ item_id: ITEM, product_name: 'Flour', sku: 'FL', unit: 'kg', quantity: 10, unit_cost: 12000, discount_amount: 0 }] };
function extraction(quantity = 10): InvoiceExtraction {
  return { document_kind: 'invoice', legibility: 'clear', unreadable_details: null, supplier_name: null,
    invoice_number: null, invoice_date: null, currency: 'IDR',
    lines: [{ description: 'Tepung', order_item_id: ITEM, unit_on_invoice: 'kg', unit_resolved: true,
      quantity, unit_price: 12000, line_discount: 0, line_total: quantity * 12000, readable: true }],
    subtotal: quantity * 12000, invoice_discount: 0, delivery_fee: 0, tax_mode: 'none', tax_amount: null,
    tax_rate_percent: null, total: quantity * 12000, total_status: 'read' };
}

const session = vi.fn();
const rateLimit = vi.fn();
const begin = vi.fn();
const download = vi.fn();
const read = vi.fn();
const record = vi.fn();
const deps: VerifyDependencies = { cors: () => null,
  json: (value, status = 200) => new Response(JSON.stringify(value), { status }),
  session, rateLimit, begin, download, read, record };
function request(body: unknown = { po_id: PO }, headers: Record<string, string> = { 'x-idempotency-key': KEY }) {
  return new Request('https://example.invalid', { method: 'POST', body: JSON.stringify(body), headers });
}
async function call(req = request()) {
  const response = await handleVerifyInvoice(req, deps);
  return { status: response.status, body: await response.json() };
}
const ids = { p_session_id: 'session-1', p_po_id: PO, p_idempotency_key: KEY };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden in unit tests'); }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  session.mockResolvedValue({ sessionId: 'session-1' });
  rateLimit.mockResolvedValue(null);
  begin.mockResolvedValue({ data: { replay: null, snapshot }, error: null });
  download.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
  read.mockResolvedValue({ ok: true, extraction: extraction(12), model: 'invoice-reader-model' });
  record.mockResolvedValue({ data: { check_id: 'c1', status: 'corrected', idempotent_replay: false }, error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('verify-po-invoice — frontière', () => {
  it('lit, juge et enregistre avec la session vérifiée, jamais une identité du corps', async () => {
    const result = await call();
    expect(result).toEqual({ status: 200, body: { check_id: 'c1', status: 'corrected', idempotent_replay: false } });
    expect(begin).toHaveBeenCalledExactlyOnceWith(ids);
    expect(download).toHaveBeenCalledExactlyOnceWith(PATH);
    expect(read).toHaveBeenCalledWith(expect.any(Uint8Array), 'application/pdf', snapshot);
    expect(record).toHaveBeenCalledExactlyOnceWith({ ...ids, p_invoice_path: PATH, p_fingerprint: 'fp-1',
      p_status: 'corrected', p_reasons: [], p_message: 'Order updated from the invoice: 1 change.',
      p_findings: [{ kind: 'quantity', label: 'Flour', item_id: ITEM, order_value: 10, invoice_value: 12 }],
      p_corrections: { lines: [{ item_id: ITEM, quantity: 12, unit_cost: 12000, discount_amount: 0 }] },
      p_extraction: extraction(12), p_model: 'invoice-reader-model' });
  });
  it('refuse sans clé d’idempotence, avec un corps élargi ou une méthode autre que POST', async () => {
    expect((await call(request({ po_id: PO }, {}))).status).toBe(400);
    expect((await call(request({ po_id: PO, session_id: 'forged' }))).body).toEqual({ error: 'invalid_body' });
    expect((await call(request({ po_id: 'not-a-uuid' }))).status).toBe(400);
    expect((await handleVerifyInvoice(new Request('https://example.invalid'), deps)).status).toBe(405);
    expect(begin).not.toHaveBeenCalled();
  });
  it('rend la réponse de session ou de limite de débit telle quelle', async () => {
    session.mockResolvedValueOnce(new Response('{"error":"session_token_required"}', { status: 401 }));
    expect((await call()).status).toBe(401);
    rateLimit.mockResolvedValueOnce(new Response('{"error":"rate_limited"}', { status: 429 }));
    expect((await call()).status).toBe(429);
    expect(begin).not.toHaveBeenCalled();
  });
  it('traduit les refus de l’instantané', async () => {
    const cases: [string, string, number, string][] = [
      ['PT401', 'session_expired', 401, 'session_expired'], ['42501', 'permission_denied', 403, 'permission_denied'],
      ['P0002', 'invoice_not_found', 404, 'invoice_not_found'], ['22023', 'po_cancelled', 409, 'po_cancelled'],
      ['22023', 'invoice_check_not_applicable', 409, 'invoice_check_not_applicable'],
      ['XX000', 'boom', 503, 'verification_unavailable']];
    for (const [code, message, status, error] of cases) {
      begin.mockResolvedValueOnce({ data: null, error: { code, message } });
      expect(await call()).toEqual({ status, body: { error } });
    }
    expect(read).not.toHaveBeenCalled();
  });
  it('rejoue un contrôle déjà enregistré sans relire la facture', async () => {
    begin.mockResolvedValueOnce({ data: { replay: { check_id: 'c0', status: 'verified' } }, error: null });
    expect(await call()).toEqual({ status: 200, body: { check_id: 'c0', status: 'verified' } });
    expect(download).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
  it('n’enregistre rien quand la facture ne se télécharge pas', async () => {
    download.mockResolvedValueOnce(null);
    expect(await call()).toEqual({ status: 503, body: { error: 'invoice_unavailable' } });
    expect(record).not.toHaveBeenCalled();
  });
  it('enregistre un échec de lecture sans extraction ni modèle', async () => {
    read.mockResolvedValueOnce({ ok: false, failure: 'service_unavailable', detail: 'http_529' });
    await call();
    expect(record.mock.calls[0][0]).toMatchObject({ p_status: 'failed', p_reasons: ['service_unavailable'],
      p_corrections: null, p_extraction: null, p_model: null, p_findings: [] });
  });
  it('classe illisible un document refusé par le lecteur', async () => {
    read.mockResolvedValueOnce({ ok: false, failure: 'document_rejected', detail: 'content_too_large' });
    await call();
    expect(record.mock.calls[0][0]).toMatchObject({ p_status: 'illegible', p_reasons: ['document_rejected'] });
  });
  it('repasse en revue, avec la même clé, une correction refusée par le bon', async () => {
    record.mockResolvedValueOnce({ data: null, error: { code: 'P0001', message: 'po_locked: payment_exists' } });
    const result = await call();
    expect(result.status).toBe(200);
    expect(record).toHaveBeenCalledTimes(2);
    expect(record.mock.calls[1][0]).toMatchObject({ ...ids, p_status: 'needs_review', p_reasons: ['order_locked'],
      p_corrections: null });
  });
  it('repasse en revue toute correction refusée par une règle du bon', async () => {
    const cases: [{ code: string; message: string }, string][] = [
      [{ code: '22003', message: 'numeric field overflow' }, 'analysis_failed'],
      [{ code: '23514', message: 'purchase_order_items_quantity_check' }, 'analysis_failed'],
      [{ code: '42501', message: 'permission_denied: purchasing.po.edit' }, 'edit_permission_required']];
    for (const [error, reason] of cases) {
      record.mockReset();
      record.mockResolvedValueOnce({ data: null, error })
        .mockResolvedValueOnce({ data: { check_id: 'c2', status: 'needs_review' }, error: null });
      expect(await call()).toEqual({ status: 200, body: { check_id: 'c2', status: 'needs_review' } });
      expect(record.mock.calls[1][0]).toMatchObject({ p_status: 'needs_review', p_reasons: [reason], p_corrections: null });
    }
  });
  it('ne conclut rien sur une erreur transitoire, une session expirée ou un autre refus de droit', async () => {
    const cases: [{ code?: string; message: string }, number, string][] = [
      [{ code: '08006', message: 'connection failure' }, 503, 'verification_unavailable'],
      [{ code: '40001', message: 'could not serialize access' }, 503, 'verification_unavailable'],
      [{ message: 'fetch failed' }, 503, 'verification_unavailable'],
      [{ code: 'PT401', message: 'session_expired' }, 401, 'session_expired'],
      [{ code: '42501', message: 'permission_denied: purchasing.po.verify_invoice' }, 403, 'permission_denied']];
    for (const [error, status, body] of cases) {
      record.mockReset();
      record.mockResolvedValueOnce({ data: null, error });
      expect(await call()).toEqual({ status, body: { error: body } });
      expect(record).toHaveBeenCalledTimes(1);
    }
  });
  it('ne déclasse pas un bon déjà vérifié', async () => {
    begin.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'invoice_already_verified' } });
    expect(await call()).toEqual({ status: 409, body: { error: 'invoice_already_verified' } });
    expect(read).not.toHaveBeenCalled();
    record.mockResolvedValueOnce({ data: null, error: { code: '22023', message: 'invoice_already_verified' } });
    expect(await call()).toEqual({ status: 409, body: { error: 'invoice_already_verified' } });
    expect(record).toHaveBeenCalledTimes(1);
  });
  it('plafonne les écarts transmis à la base', async () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
    begin.mockResolvedValueOnce({ data: { replay: null, snapshot: { ...snapshot, editable: false,
      items: many.map(({ id }) => ({ ...snapshot.items[0], item_id: id })) } }, error: null });
    await call();
    expect(record.mock.calls[0][0].p_findings).toHaveLength(200);
  });
  it('signale un bon ou une facture changés pendant la lecture', async () => {
    record.mockResolvedValueOnce({ data: null, error: { code: 'PT409', message: 'po_changed' } });
    expect(await call()).toEqual({ status: 409, body: { error: 'po_changed' } });
    expect(record).toHaveBeenCalledTimes(1);
  });
  it('déduit le type de média de l’extension', () => {
    expect(mediaTypeOf('a/b.PDF')).toBe('application/pdf');
    expect(mediaTypeOf('a/b.jpeg')).toBe('image/jpeg');
    expect(mediaTypeOf('a/b.jpg')).toBe('image/jpeg');
    expect(mediaTypeOf('a/b.png')).toBeNull();
  });
});

describe('lecteur de facture', () => {
  it('envoie le document, le schéma, l’effort élevé et le repli serveur, sans quantités ni prix du bon', () => {
    const body = buildRequest(new Uint8Array([1, 2, 3]), 'application/pdf', snapshot) as unknown as RequestShape;
    expect(body).toMatchObject({ model: INVOICE_MODEL, max_tokens: 16000, fallbacks: 'default',
      betas: ['server-side-fallback-2026-07-01'], thinking: { type: 'adaptive' },
      output_config: { effort: 'high', format: { type: 'json_schema', schema: EXTRACTION_SCHEMA } } });
    const [document, text] = body.messages[0].content;
    expect(document).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'AQID' } });
    expect(text.text).toContain(ITEM);
    expect(text.text).not.toContain('12000');
    expect(text.text).not.toMatch(/quantity/);
    const image = buildRequest(new Uint8Array([1]), 'image/jpeg', snapshot) as unknown as RequestShape;
    expect(image.messages[0].content[0].type).toBe('image');
  });
  it('déclare un schéma fermé où chaque champ est requis', () => {
    const objects = [EXTRACTION_SCHEMA, (EXTRACTION_SCHEMA.properties.lines as { items: typeof EXTRACTION_SCHEMA }).items];
    for (const schema of objects) {
      expect(schema.additionalProperties).toBe(false);
      expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort());
    }
  });
  it('reste sous la limite de champs union de l’API (sinon HTTP 400, aucune facture lue)', () => {
    const lines = (EXTRACTION_SCHEMA.properties.lines as { items: typeof EXTRACTION_SCHEMA }).items;
    const unions = [EXTRACTION_SCHEMA, lines].flatMap((schema) => Object.values(schema.properties))
      .filter((property) => 'anyOf' in property || Array.isArray((property as { type?: unknown }).type));
    expect(unions.length).toBeLessThanOrEqual(MAX_UNION_FIELDS);
    expect(JSON.stringify(EXTRACTION_SCHEMA)).not.toMatch(/"type":\[/);
  });
  it('rend null les champs texte laissés vides par le lecteur', () => {
    const blank = { ...extraction(), supplier_name: '', invoice_number: ' ', currency: '',
      unreadable_details: '', invoice_date: '',
      lines: [{ ...extraction().lines[0], unit_on_invoice: '' }] };
    const response = { stop_reason: 'end_turn', model: 'm', content: [{ type: 'text', text: JSON.stringify(blank) }] };
    const result = parseResponse(response);
    expect(result).toMatchObject({ ok: true, extraction: { supplier_name: null, invoice_number: null, currency: null,
      unreadable_details: null, invoice_date: null, lines: [{ unit_on_invoice: null, order_item_id: ITEM }] } });
    expect(blankToNull({ ...extraction(), supplier_name: 'PT Sari' })).toMatchObject({ supplier_name: 'PT Sari' });
  });
  it('encode en base64 au-delà d’une tranche', () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
  it('vérifie la raison d’arrêt avant de lire le contenu', () => {
    const ok = { stop_reason: 'end_turn', model: 'fallback-reader-model', content: [{ type: 'thinking', thinking: '' },
      { type: 'text', text: JSON.stringify(extraction()) }] };
    expect(parseResponse(ok)).toEqual({ ok: true, extraction: extraction(), model: 'fallback-reader-model' });
    expect(parseResponse({ ...ok, stop_reason: 'refusal' })).toMatchObject({ ok: false, failure: 'analysis_failed', detail: 'refusal' });
    expect(parseResponse({ ...ok, stop_reason: 'max_tokens' })).toMatchObject({ ok: false, detail: 'max_tokens' });
    expect(parseResponse({ ...ok, stop_reason: 'model_context_window_exceeded' })).toMatchObject({ failure: 'document_rejected' });
    expect(parseResponse({ ...ok, content: [{ type: 'text', text: '{' }] })).toMatchObject({ detail: 'invalid_json' });
    expect(parseResponse({ ...ok, content: [{ type: 'text', text: '{"lines":[]}' }] })).toMatchObject({ detail: 'invalid_extraction' });
  });
  it('classe les erreurs du service', () => {
    const http = (status: number, message = 'x') => Object.assign(new Error(message), { status });
    expect(classifyError(http(413)).failure).toBe('document_rejected');
    expect(classifyError(http(400, 'The PDF specified was not valid')).failure).toBe('document_rejected');
    expect(classifyError(http(400, 'max_tokens: invalid')).failure).toBe('analysis_failed');
    expect(classifyError(http(400, 'image exceeds 5 MB maximum: 7340032 bytes > 5242880 bytes')).failure)
      .toBe('document_rejected');
    expect(classifyError(http(400, 'A maximum of 100 PDF pages may be provided: too many pages')).failure)
      .toBe('document_rejected');
    // Une requête mal formée qui cite le PDF n'accuse pas le fichier.
    expect(classifyError(http(400, "messages.0.content.0.document.source.media_type: Input should be 'application/pdf'"))
      .failure).toBe('analysis_failed');
    expect(classifyError(http(400, 'thinking: budget_tokens is not supported')).failure).toBe('analysis_failed');
    expect(classifyError(http(429)).failure).toBe('service_unavailable');
    expect(classifyError(http(529)).failure).toBe('service_unavailable');
    expect(classifyError(http(401)).failure).toBe('service_unavailable');
    expect(classifyError(new Error('Connection error.')).failure).toBe('service_unavailable');
    expect(classifyError(http(422)).failure).toBe('analysis_failed');
  });
  it('n’appelle rien sans clé et ne relance pas d’essai automatique', async () => {
    expect(await readInvoice(null, new Uint8Array([1]), 'application/pdf', snapshot))
      .toEqual({ ok: false, failure: 'service_unavailable', detail: 'not_configured' });
    const create = vi.fn().mockRejectedValue(Object.assign(new Error('overloaded'), { status: 529 }));
    const client: MessagesClient = { beta: { messages: { create } } };
    expect(await readInvoice(client, new Uint8Array([1]), 'image/jpeg', snapshot))
      .toEqual({ ok: false, failure: 'service_unavailable', detail: 'http_529' });
    expect(create).toHaveBeenCalledWith(expect.any(Object), { timeout: READ_TIMEOUT_MS, maxRetries: 0 });
  });
});
